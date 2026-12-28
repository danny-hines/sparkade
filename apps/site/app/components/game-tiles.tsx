import type { ArcadeCard } from '@/lib/arcade';
import { GameCardArt } from '../play/game-card-art';
import { ArcadeEmpty, gameTypeLabel } from './arcade-ui';

const count = (value: number | undefined, one: string, many: string) =>
  value ? ` · ${value} ${value === 1 ? one : many}` : '';

/** Covers to pick a game from. Everything else about a game is on its own page. */
export function GameTiles({ games }: { games: ArcadeCard[] }) {
  if (!games.length)
    return (
      <ArcadeEmpty title="No games here yet" description="Come back soon for something new." />
    );
  return (
    <ul className="arc-tiles">
      {games.map((game) => (
        <li key={game.id}>
          <a href={`/p/${game.id}`}>
            <span className="arc-tile-art">
              <GameCardArt src={game.keyArtUrl} title={game.title} preload={false} />
            </span>
            <strong>{game.title}</strong>
          </a>
          <small>
            {gameTypeLabel(game.archetype)} ·{' '}
            {game.creatorHandle ? (
              <a href={`/u/${game.creatorHandle}`}>@{game.creatorHandle}</a>
            ) : (
              game.kioskName
            )}
            {count(game.plays, 'play', 'plays')}
            {count(game.likes, 'like', 'likes')}
          </small>
        </li>
      ))}
    </ul>
  );
}
