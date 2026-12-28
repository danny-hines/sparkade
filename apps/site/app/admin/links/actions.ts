'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdminIdentity } from '@/lib/admin-auth';
import {
  createFriendLink,
  FriendLinkError,
  replaceFriendLink,
  turnOffFriendLink,
  updateFriendLink,
} from '@/lib/friend-links';
import { LinkSecretError } from '@/lib/link-codes';

function finish(message: string, options: { id?: string; error?: boolean } = {}): never {
  const params = new URLSearchParams({
    notice: message,
    tone: options.error ? 'error' : 'success',
  });
  revalidatePath('/admin/links');
  redirect(`/admin/links?${params}${options.id ? `#link-${options.id}` : ''}`);
}

function linkInput(form: FormData) {
  return {
    label: String(form.get('label') ?? ''),
    limitUsd: Number(form.get('limitUsd')),
    expiresOn: String(form.get('expiresOn') ?? ''),
  };
}

/** The message to show, or null when the change worked. */
async function problem(work: () => Promise<unknown>): Promise<string | null> {
  try {
    await work();
    return null;
  } catch (error) {
    if (error instanceof FriendLinkError || error instanceof LinkSecretError) return error.message;
    console.error('Friend link change failed', error instanceof Error ? error.name : 'unknown');
    return 'That didn’t work. Please try again.';
  }
}

export async function createLinkAction(form: FormData): Promise<never> {
  const admin = await requireAdminIdentity();
  const input = linkInput(form);
  let id = '';
  const failed = await problem(async () => {
    ({ id } = await createFriendLink(input, admin.userId));
  });
  if (failed) finish(failed, { error: true });
  finish('Link created. Copy it below and send it.', { id });
}

export async function changeLinkAction(form: FormData): Promise<never> {
  const admin = await requireAdminIdentity();
  const id = String(form.get('id') ?? ''),
    action = String(form.get('action') ?? '');
  const changes: Record<string, { run: () => Promise<unknown>; done: string }> = {
    save: { run: () => updateFriendLink(id, linkInput(form), admin.userId), done: 'Link saved.' },
    replace: {
      run: () => replaceFriendLink(id, admin.userId),
      done: 'New link ready to copy. The old one no longer works.',
    },
    'turn-off': {
      run: () => turnOffFriendLink(id, admin.userId),
      done: 'Link turned off.',
    },
  };
  const change = Object.hasOwn(changes, action) ? changes[action] : undefined;
  if (!change) finish('Choose what to change.', { error: true });
  const failed = await problem(change.run);
  finish(failed ?? change.done, { id, error: failed !== null });
}
