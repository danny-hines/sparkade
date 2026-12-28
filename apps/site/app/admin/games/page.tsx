import { ADMIN_GAME_LIMIT, listAdminGames } from '@/lib/admin-games';
import { listFriendLinks } from '@/lib/friend-links';
import { listManagedKiosks } from '@/lib/kiosks';
import { GameWall, type GameFilter } from '../game-wall';
import { getAdminPageIdentity } from '../page-access';

export const metadata = { title: 'Admin · Games' };
export const dynamic = 'force-dynamic';

export default async function GamesPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string | string[] }>;
}) {
  const identity = await getAdminPageIdentity('/admin/games');
  if (!identity) return null;
  const [games, kiosks, links, { show }] = await Promise.all([
    listAdminGames({ adminUserId: identity.userId }),
    listManagedKiosks(identity.userId),
    listFriendLinks(),
    searchParams,
  ]);
  const filter = ['public', 'link', 'failed'].includes(String(show)) ? (show as GameFilter) : 'all';
  return (
    <GameWall
      // A link from Home to one filter has to win over whatever was chosen before.
      key={filter}
      games={games}
      makers={{
        kiosks: kiosks
          .filter((kiosk) => !kiosk.revokedAt || kiosk.gameCount)
          .map(({ id, name }) => ({ id, name })),
        friends: links.map(({ id, label }) => ({ id, name: label })),
      }}
      initialShow={filter}
      capped={games.length === ADMIN_GAME_LIMIT}
    />
  );
}
