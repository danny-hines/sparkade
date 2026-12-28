import type { FriendLink } from '@/lib/friend-links';

export function shortDay(day: string) {
  // Only a day, so it must not shift with the time zone.
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  });
}

/** What the link can still do, in a few words. */
export function LinkStatus({ link }: { link: FriendLink }) {
  if (link.status === 'off') return <span className="adm-sub">Turned off</span>;
  if (link.status === 'expired')
    return <span className="adm-warn">Ended {shortDay(link.expiresOn!)}</span>;
  if (link.status === 'used-up') return <span className="adm-warn">Out of games</span>;
  return (
    <>
      About {link.gamesLeft} {link.gamesLeft === 1 ? 'game' : 'games'} left
    </>
  );
}
