'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { AdminGame, AdminGameDetails } from '@/lib/admin-games';
import { ago } from '@/lib/relative-time';
import { gameTypeLabel } from '../components/arcade-ui';
import { SourcePhoto } from '../components/source-photo';
import { CopyButton } from './copy-button';
import { Cover } from './cover';
import { ConfirmButton, useAdminAction } from './feedback';
import { gameDetailsAction, setGamesVisibilityAction, takeDownGameAction } from './games/actions';
import { Sheet } from './sheet';

function VisibilitySwitch({ game }: { game: AdminGame }) {
  const { run, pending } = useAdminAction();
  return (
    <label className="adm-switch">
      <input
        type="checkbox"
        role="switch"
        checked={game.listed}
        disabled={pending}
        onChange={(event) => {
          const form = new FormData();
          form.set('gameId', game.id);
          form.set('visibility', event.target.checked ? 'listed' : 'unlisted');
          run(() => setGamesVisibilityAction(form));
        }}
      />
      <span>
        In the public arcade
        <small>Off: only people with its link can play.</small>
      </span>
    </label>
  );
}

export function GameSheet({ game, onClose }: { game: AdminGame; onClose: () => void }) {
  const [details, setDetails] = useState<AdminGameDetails | null | 'loading'>('loading');
  useEffect(() => {
    let current = true;
    gameDetailsAction(game.id).then(
      (found) => current && setDetails(found),
      () => current && setDetails(null),
    );
    return () => {
      current = false;
    };
  }, [game.id]);
  const more = details === 'loading' ? null : details;
  const { maker } = game;
  const makerHref =
    maker.kind === 'kiosk' && maker.id
      ? `/admin/kiosks/${maker.id}`
      : maker.kind === 'friend'
        ? `/admin/friends/${maker.id}`
        : null;
  const playable = game.state === 'ready';
  return (
    <Sheet label={game.title} onClose={onClose}>
      <Cover src={game.cover} className="adm-sheet-cover" />
      <h2 className="adm-sheet-title">{game.title}</h2>
      {more?.tagline && more.tagline !== more.idea && <p className="adm-sub">{more.tagline}</p>}
      {more?.problem && <p className="adm-warn adm-gap">{more.problem}</p>}
      {game.state === 'removed' && <p className="adm-warn adm-gap">You took this game down.</p>}
      {playable && maker.kind === 'kiosk' && <VisibilitySwitch game={game} />}
      <dl className="adm-facts">
        <dt>Made by</dt>
        <dd>{makerHref ? <Link href={makerHref}>{maker.name}</Link> : maker.name}</dd>
        <dt>Type</dt>
        <dd>{gameTypeLabel(game.type)}</dd>
        <dt>Made</dt>
        <dd suppressHydrationWarning>{ago(game.createdAt)}</dd>
        {details === 'loading' ? (
          <>
            <dt>Cost</dt>
            <dd className="adm-sub">…</dd>
          </>
        ) : (
          more?.costUsd != null && (
            <>
              <dt>Cost</dt>
              <dd>
                {more.costIncomplete ? 'At least ' : ''}${more.costUsd.toFixed(2)}
              </dd>
            </>
          )
        )}
        {playable && maker.kind !== 'kiosk' && (
          <>
            <dt>Shown</dt>
            <dd>
              {game.listed ? 'In the public arcade' : 'Link only'}
              {maker.kind === 'friend' && <span className="adm-sub"> ({maker.name} decides)</span>}
            </dd>
          </>
        )}
        {more?.heroName && (
          <>
            <dt>Hero</dt>
            <dd>{more.heroName}</dd>
          </>
        )}
      </dl>
      {more?.idea && (
        <div className="adm-idea">
          <h3>What they asked for</h3>
          <p>{more.idea}</p>
        </div>
      )}
      {more?.hasPhoto && <SourcePhoto gameId={game.id} />}
      <div className="adm-acts">
        {playable && (
          <>
            <a className="adm-btn main" href={`/p/${game.id}`}>
              Play
            </a>
            <CopyButton path={`/p/${game.id}`} copied="Game link copied." />
          </>
        )}
        {(game.state === 'making' || (game.state === 'failed' && maker.kind === 'kiosk')) && (
          <a className="adm-btn" href={`/p/${game.id}`}>
            Open its page
          </a>
        )}
        {maker.kind === 'you' && (
          <a className="adm-btn" href={`/me/games/${game.id}`}>
            Open in your library
          </a>
        )}
        {game.state === 'review' && (
          <Link className="adm-btn main" href={`/admin/games/${game.id}`}>
            Review it
          </Link>
        )}
        {playable && maker.kind !== 'kiosk' && more?.jobId && (
          <ConfirmButton
            action={takeDownGameAction}
            fields={{ jobId: more.jobId }}
            label="Take down"
            explain="Nobody will be able to play it, and this can’t be undone."
            yes="Take it down"
          >
            <label>
              Why? Only you see this.
              <input className="adm-in" name="reason" maxLength={1000} required autoFocus />
            </label>
          </ConfirmButton>
        )}
      </div>
    </Sheet>
  );
}
