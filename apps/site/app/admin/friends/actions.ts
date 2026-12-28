'use server';

import { revalidatePath } from 'next/cache';
import { requireAdminIdentity } from '@/lib/admin-auth';
import {
  addToFriendLink,
  createFriendLink,
  FriendLinkError,
  replaceFriendLink,
  turnOffFriendLink,
  updateFriendLink,
} from '@/lib/friend-links';
import { LinkSecretError } from '@/lib/link-codes';
import { done, problem, shortId, text, type AdminResult } from '../result';

const linkInput = (form: FormData) => ({
  label: text(form, 'label'),
  limitUsd: Number(form.get('limitUsd')),
  expiresOn: text(form, 'expiresOn'),
});

async function change(work: () => Promise<AdminResult>): Promise<AdminResult> {
  try {
    const result = await work();
    revalidatePath('/admin', 'layout');
    return result;
  } catch (error) {
    if (error instanceof FriendLinkError || error instanceof LinkSecretError)
      return problem(error.message);
    console.error('Friend link change failed', error instanceof Error ? error.name : 'unknown');
    return problem('That didn’t work. Please try again.');
  }
}

export async function createLinkAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  return change(async () => {
    const { id } = await createFriendLink(linkInput(form), admin.userId);
    return done('Link made. Copy it and send it.', `/admin/friends/${id}`);
  });
}

export async function saveLinkAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  return change(async () => {
    await updateFriendLink(shortId(form, 'id'), linkInput(form), admin.userId);
    return done('Saved.');
  });
}

export async function addMoneyAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  return change(async () => {
    const limit = await addToFriendLink(
      shortId(form, 'id'),
      Number(form.get('amountUsd')),
      admin.userId,
    );
    return done(`The limit is now $${limit.toFixed(2)}.`);
  });
}

export async function replaceLinkAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  return change(async () => {
    await replaceFriendLink(shortId(form, 'id'), admin.userId);
    return done('New link ready to copy. The old one no longer works.');
  });
}

export async function turnOffLinkAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  return change(async () => {
    await turnOffFriendLink(shortId(form, 'id'), admin.userId);
    return done('Link turned off.');
  });
}
