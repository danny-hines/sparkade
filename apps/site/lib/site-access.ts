import { cache } from 'react';
import { cookies } from 'next/headers';
import { getAdminIdentity } from './admin-auth';
import { friendUserId } from './creation-budget';
import { findFriendLink } from './friend-links';

export const LINK_COOKIE = 'sparkade_link';
export const LINK_COOKIE_SECONDS = 365 * 24 * 60 * 60;
/** Readable by the page, so signed-out visitors never poll for notifications. Grants nothing. */
export const SIGNED_IN_COOKIE = 'sparkade_signed_in';

export interface SiteMember {
  userId: string;
  admin: boolean;
  /** The friend link they came in through; null for the admin. */
  link: { id: string; label: string } | null;
}

/**
 * Every website identity check goes through here. The admin has a password
 * session; a friend has the code from their link. Turning a link off or
 * replacing it applies on that person's next request.
 */
export const getSiteMember = cache(async (): Promise<SiteMember | null> => {
  const admin = await getAdminIdentity();
  if (admin) return { userId: admin.userId, admin: true, link: null };
  const code = (await cookies()).get(LINK_COOKIE)?.value;
  const link = code ? await findFriendLink(code) : null;
  return link ? { userId: friendUserId(link.id), admin: false, link } : null;
});
