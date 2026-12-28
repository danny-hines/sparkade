import { ARCHETYPE_IDS } from '@sparkade/shared';
import { browseGames } from '@/lib/arcade';
import { SiteFrame } from './components/site-frame';
import { gameTypeLabel } from './components/arcade-ui';
import { GameTiles } from './components/game-tiles';
export const dynamic = 'force-dynamic';
export default async function HomePage() {
  const [recent, top] = await Promise.all([
    browseGames({ limit: 8 }),
    browseGames({ limit: 4, sort: 'likes' }),
  ]);
  return (
    <SiteFrame active="home">
      <section className="arc-hero arc-home-hero">
        <span className="arc-kicker">A new kind of arcade</span>
        <h1>
          Small games.
          <br />
          <em>Big imagination.</em>
        </h1>
        <p>Play something someone dreamed up. Then turn your own idea into a game worth sharing.</p>
        <div className="arc-hero-actions">
          <a className="arc-button" href="/create">
            Create a game <span aria-hidden="true">↗</span>
          </a>
          <a className="arc-button-secondary" href="/play">
            Explore the arcade
          </a>
        </div>
        <div className="arc-type-links">
          {ARCHETYPE_IDS.map((type) => (
            <a key={type} href={`/play?type=${type}`}>
              {gameTypeLabel(type)} ↗
            </a>
          ))}
        </div>
      </section>
      <section className="arc-section">
        <div className="arc-section-heading">
          <div>
            <span className="arc-kicker">Fresh from the community</span>
            <h2>Recently published</h2>
          </div>
          <a href="/play">View all →</a>
        </div>
        <GameTiles games={recent.games} />
      </section>
      {top.games.some((g) => g.likes > 0) && (
        <section className="arc-section">
          <div className="arc-section-heading">
            <div>
              <span className="arc-kicker">Player favorites</span>
              <h2>Most loved</h2>
            </div>
            <a href="/play?sort=likes">See the favorites →</a>
          </div>
          <GameTiles games={top.games.filter((g) => g.likes > 0)} />
        </section>
      )}
      <section className="arc-panel arc-create-banner">
        <div>
          <span className="arc-kicker">Friends beta</span>
          <h2>Your idea gets the next turn.</h2>
          <p>Start with a prompt. Get a playable game. Publish it when you’re ready.</p>
        </div>
        <a className="arc-button" href="/create">
          Make something yours →
        </a>
      </section>
    </SiteFrame>
  );
}
