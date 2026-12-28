'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { adminAuditEvent } from '@/lib/admin-audit';
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_SECONDS,
  adminPassword,
  adminUserId,
  createAdminSession,
  isAdminPassword,
} from '@/lib/admin-auth';
import { ensureArcadeSchema } from '@/lib/arcade-schema';
import { friendUserId } from '@/lib/creation-budget';
import { getSql } from '@/lib/db';
import { findFriendLink, getFriendLink, markFriendLinkOpened } from '@/lib/friend-links';
import { parseLinkCode } from '@/lib/link-codes';
import { forgiveGuesses, GUESS_WINDOW_MINUTES, requestNetwork, takeGuess } from '@/lib/rate-limit';
import { safeReturnPath } from '@/lib/return-path';
import {
  getSiteMember,
  LINK_COOKIE,
  LINK_COOKIE_SECONDS,
  SIGNED_IN_COOKIE,
} from '@/lib/site-access';

const PASSWORD_GUESSES = 8;
const LINK_GUESSES = 20;

/** A browser is signed in one way at a time, so what it shows is never ambiguous. */
async function signIn(name: string, value: string, maxAge: number) {
  const jar = await cookies();
  const options = {
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge,
  } as const;
  jar.delete(name === ADMIN_COOKIE ? LINK_COOKIE : ADMIN_COOKIE);
  jar.set(name, value, { ...options, httpOnly: true });
  jar.set(SIGNED_IN_COOKIE, '1', options);
}

export async function signInAdminAction(_previous: { error: string }, form: FormData) {
  if (!adminPassword()) return { error: 'No admin password is set up for this site.' };
  const network = requestNetwork(await headers());
  if (!(await takeGuess('admin-password', network, PASSWORD_GUESSES)))
    return { error: `Too many wrong passwords. Try again in ${GUESS_WINDOW_MINUTES} minutes.` };
  if (!isAdminPassword(String(form.get('password') ?? '')))
    return { error: 'That password isn’t right.' };
  await forgiveGuesses('admin-password', network);
  await signIn(ADMIN_COOKIE, createAdminSession(), ADMIN_SESSION_SECONDS);
  await ensureArcadeSchema();
  await adminAuditEvent(getSql(), {
    actorUserId: adminUserId(),
    action: 'sign-in',
    targetType: 'admin',
    targetId: adminUserId(),
  });
  redirect(safeReturnPath(form.get('next'), '/admin'));
}

export type OpenLinkResult = { next: string } | { error: string } | { ask: string };

/** `replace` confirms signing out whoever this browser is signed in as. */
export async function openFriendLinkAction(
  input: unknown,
  next: unknown,
  replace: boolean,
): Promise<OpenLinkResult> {
  const network = requestNetwork(await headers());
  if (!(await takeGuess('friend-link', network, LINK_GUESSES)))
    return { error: `Too many tries. Wait ${GUESS_WINDOW_MINUTES} minutes and open it again.` };
  const link = await findFriendLink(input);
  if (!link)
    return { error: 'This link doesn’t work any more. Ask the person who sent it for a new one.' };
  await forgiveGuesses('friend-link', network);
  const current = await getSiteMember();
  if (current && current.userId !== friendUserId(link.id) && replace !== true)
    return {
      ask: current.admin
        ? 'You’re signed in as the admin on this device. Opening this link signs you out.'
        : 'This device is already using a different link. Opening this one replaces it.',
    };
  await signIn(LINK_COOKIE, parseLinkCode(input)!, LINK_COOKIE_SECONDS);
  await markFriendLinkOpened(link.id);
  const details = (await getFriendLink(link.id))!;
  const first = details.status === 'active' && !details.gamesMade && !details.gamesActive;
  return { next: safeReturnPath(next, first ? '/create' : '/me') };
}

export async function signOutAction() {
  const jar = await cookies();
  for (const name of [ADMIN_COOKIE, LINK_COOKIE, SIGNED_IN_COOKIE]) jar.delete(name);
  redirect('/');
}
