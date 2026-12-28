import type { GameSpec } from '@sparkade/shared';
import type { PublicGame } from '@/lib/public-games';
import { gameTypeLabel } from '../../components/arcade-ui';
import { FavoriteButton } from '../../components/game-controls';
import { HighScoresButton } from '../../components/high-scores-button';
import { PublicGamePlayer } from './public-game-player';
import { ShareButton } from './share-button';

const BUTTON = 'arc-button-secondary arc-button-small';

export type GameViewer = {
  /** The maker's public name, when a person made it on the website. */
  handle: string | null;
  signedIn: boolean;
  saved: boolean;
};

/** A finished game: the game itself first, and what it is underneath. */
export function GameView({
  game,
  spec,
  viewer,
}: {
  game: PublicGame;
  spec: GameSpec;
  viewer: GameViewer;
}) {
  const title = game.title ?? spec.meta.title;
  return (
    <>
      <PublicGamePlayer id={game.id} spec={spec} assets={game.assets} />
      <div className="game-about">
        <div>
          <h1>{title}</h1>
          {spec.meta.tagline && <p>{spec.meta.tagline}</p>}
          <p className="game-maker">
            {gameTypeLabel(spec.archetype)}{' '}
            {viewer.handle ? (
              <>
                by <a href={`/u/${viewer.handle}`}>@{viewer.handle}</a>
              </>
            ) : (
              `from ${game.kioskName}`
            )}
          </p>
        </div>
        <div className="game-actions">
          <ShareButton game={game} className={BUTTON} />
          <HighScoresButton id={game.id} title={title} className={BUTTON} />
          {viewer.signedIn && (
            <FavoriteButton id={game.id} saved={viewer.saved} className={BUTTON} />
          )}
        </div>
      </div>
    </>
  );
}
