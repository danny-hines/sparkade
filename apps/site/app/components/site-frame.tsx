import { cache, type ReactNode } from 'react';
import { ensureProfile } from '@/lib/arcade';
import { getFriendLink } from '@/lib/friend-links';
import { getSiteMember } from '@/lib/site-access';
import { ArcadeHeader, ArcadeFooter, type ArcadeNavKey } from './arcade-ui';
import { SignOutButton } from './sign-out-button';

export const viewer = cache(async () => {
  const member = await getSiteMember();
  if (!member) return null;
  const [profile, link] = await Promise.all([
    ensureProfile(member.userId),
    member.link ? getFriendLink(member.link.id) : null,
  ]);
  // Null for the admin, who has no limit of their own.
  return { ...profile, admin: member.admin, gamesLeft: link && canCreate(link) };
});

/** An expired link keeps its balance but cannot use it. */
function canCreate(link: NonNullable<Awaited<ReturnType<typeof getFriendLink>>>) {
  return link.status === 'active' ? link.gamesLeft : 0;
}

export async function SiteFrame({
  children,
  active,
}: {
  children: ReactNode;
  active?: ArcadeNavKey;
}) {
  const user = await viewer();
  return (
    <>
      <ArcadeHeader
        active={active}
        viewer={user ? { ...user, accountMenu: <SignOutButton /> } : null}
      />
      <main className="arc-shell arc-main">{children}</main>
      <ArcadeFooter />
    </>
  );
}
