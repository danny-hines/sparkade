import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getAdminPageIdentity } from '../../page-access';
import { getSql } from '@/lib/db';
import { ensureArcadeSchema, env } from '@/lib/arcade';
import { readWebsiteFinal } from '@/lib/website-generation';
import { AdminForm } from '../../feedback';
import { reviewGameAction } from '../actions';
import { PublicGamePlayer } from '../../../p/[id]/public-game-player';
import { SourcePhoto } from '../../../components/source-photo';
export const metadata = { title: 'Admin · Review a game' };
export const dynamic = 'force-dynamic';

function Decision({
  jobId,
  version = '',
  approve,
  label,
}: {
  jobId: string;
  version?: string;
  approve: 'approve-input' | 'approve-output';
  label: string;
}) {
  return (
    <AdminForm action={reviewGameAction} className="adm-form narrow">
      <input name="jobId" type="hidden" value={jobId} />
      <input name="version" type="hidden" value={version} />
      <label>
        Why? Only you see this.
        <input className="adm-in" name="reason" required maxLength={1000} />
      </label>
      <div className="adm-acts">
        <button className="adm-btn main" name="decision" value={approve}>
          {label}
        </button>
        <button className="adm-btn warn" name="decision" value="reject">
          Turn down
        </button>
      </div>
    </AdminForm>
  );
}

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await getAdminPageIdentity(`/admin/games/${id}`))) return null;
  await ensureArcadeSchema();
  const [game] = await getSql()`SELECT p.*,g.job_id,g.prompt,j.status AS job_status,
      g.review_policy='legacy' AND g.input_review='pending' AND j.status='queued' AS idea_only,j.state->'job'->'creationBrief'->>'heroName' AS hero_name,
      j.state->'job'->>'hasPhoto'='true' AND j.checkpoint<>'' AND NOT j.cleanup_pending
        AND j.status NOT IN ('done','canceled') AND g.input_review<>'rejected' AS has_photo
      FROM public_games p JOIN arcade_generations g ON g.game_id=p.id
      JOIN generation_jobs j ON j.id=g.job_id WHERE p.id=${id} AND p.environment=${env()}`;
  if (!game || game.deleted_at) notFound();
  if (game.idea_only)
    return (
      <>
        <Link className="adm-back" href="/admin/games">
          ‹ Games
        </Link>
        <div className="adm-head">
          <h1>An idea waiting for you</h1>
        </div>
        {game.hero_name && <p>Hero: {game.hero_name}</p>}
        <p className="adm-idea">{game.prompt}</p>
        {game.has_photo && <SourcePhoto gameId={id} />}
        <hr />
        <Decision jobId={game.job_id} approve="approve-input" label="Approve and make it" />
      </>
    );
  const final = await readWebsiteFinal(id);
  if (!final) notFound();
  return (
    <>
      <Link className="adm-back" href="/admin/games">
        ‹ Games
      </Link>
      <div className="adm-head">
        <h1>{final.bundle.spec.meta.title}</h1>
      </div>
      {game.hero_name && <p>Hero: {game.hero_name}</p>}
      <p className="adm-idea">{game.prompt}</p>
      {game.has_photo && <SourcePhoto gameId={id} />}
      <PublicGamePlayer
        trackPlays={false}
        id={id}
        spec={final.bundle.spec}
        assets={game.assets_json}
      />
      <hr />
      <h2>Everything in it</h2>
      <div className="arc-review-grid">
        {final.bundle.manifest.assets.map((a) => (
          <figure key={a.filename}>
            {a.mimeType.startsWith('audio/') ? (
              // A platformer2 game's recorded music. Never plays by itself.
              <audio controls preload="none" src={`/api/games/${id}/assets/${a.filename}`} />
            ) : a.mimeType.startsWith('image/') ? (
              <img src={`/api/games/${id}/assets/${a.filename}`} alt={a.filename} />
            ) : (
              <a href={`/api/games/${id}/assets/${a.filename}`}>Open {a.mimeType}</a>
            )}
            <figcaption>{a.filename}</figcaption>
          </figure>
        ))}
      </div>
      <details className="adm-more-list">
        <summary>Text and game data</summary>
        <pre className="arc-review-json">{JSON.stringify(final.bundle.spec, null, 2)}</pre>
      </details>
      {game.job_status === 'review' && (
        <>
          <hr />
          <Decision
            jobId={game.job_id}
            version={game.version_hash}
            approve="approve-output"
            label="Approve"
          />
        </>
      )}
    </>
  );
}
