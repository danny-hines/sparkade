import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { getActiveWebsiteGames, overallBudget, settings } from '@/lib/arcade';
import { creationProblem } from '@/lib/creation-access';
import { GamesLeft } from '../components/games-left';
import { SiteFrame, viewer } from '../components/site-frame';
import { JobRefresh } from '../me/games/[id]/refresh';
import { MAX_ACTIVE_WEBSITE_GAMES } from '@/lib/website-creation-policy';
import { CreateForm } from './create-form';
export const metadata = { title: 'Create a game', robots: { index: false, follow: false } };
export default async function CreatePage() {
  const user = await viewer();
  if (!user) redirect('/join?next=/create');
  const [config, activeGames, budget] = await Promise.all([
    settings(),
    getActiveWebsiteGames(user.userId),
    overallBudget(),
  ]);
  const problem = await creationProblem(user, config);
  return (
    <SiteFrame active="create">
      <section className="arc-hero">
        <span className="arc-kicker">Your imagination. Playable.</span>
        <h1>What will you make?</h1>
        <p>
          Share an idea or let Muse surprise you. We’ll build the world, the art, and the game.
        </p>
      </section>
      <div className="arc-create-layout">
        <section className="arc-panel">
          {problem && <p className="arc-message">{problem}</p>}
          <CreateForm
            activeGames={activeGames}
            limited={user.gamesLeft !== null}
            disabled={problem !== null}
            submissionKey={randomUUID()}
          />
          {activeGames.length > 0 && (
            <JobRefresh message="This page updates automatically as game slots become available." />
          )}
        </section>
        <aside className="arc-panel">
          <GamesLeft gamesLeft={user.gamesLeft} budget={budget} />
          <hr />
          <h2>From idea to arcade</h2>
          <ol className="arc-steps">
            <li>
              Choose your game type and add any personal touches. Muse checks your idea and photo
              automatically.
            </li>
            <li>We generate your game. Follow along in your library.</li>
            <li>After an automatic final content check, play and share its direct link.</li>
            <li>Publish when you want it in the public arcade.</li>
          </ol>
          <p className="arc-fine-print">
            Keep it PG-13 or under. Profanity and light fighting are fine; sexual, hateful, or
            graphic content is not. You can have up to {MAX_ACTIVE_WEBSITE_GAMES} games in progress
            at a time.
          </p>
        </aside>
      </div>
    </SiteFrame>
  );
}
