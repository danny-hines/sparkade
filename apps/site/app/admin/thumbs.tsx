import type { AdminGame } from '@/lib/admin-games';
import { Cover } from './cover';

/** The three newest covers, as a hint of what is inside. */
export function Thumbs({ games }: { games: AdminGame[] }) {
  return (
    <span className="adm-thumbs" aria-hidden="true">
      {games
        .filter((game) => game.cover)
        .slice(0, 3)
        .map((game) => (
          <Cover key={game.id} src={game.cover} />
        ))}
    </span>
  );
}
