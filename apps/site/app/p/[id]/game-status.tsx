'use client';

import { useEffect, useState } from 'react';
import type { PublicGame } from '@/lib/public-games';
import { FAILED_POLL_MS, nextGameStatusPoll } from '@/lib/public-game-polling';
import { GameView, type GameViewer } from './game-view';

const STATUS_LABELS = {
  queued: 'Reserved',
  generating: 'Building',
  ready: 'Ready',
  failed: 'Needs attention',
} as const;

export function GameStatus({
  initialGame,
  viewer,
}: {
  initialGame: PublicGame;
  viewer: GameViewer;
}) {
  const [game, setGame] = useState(initialGame);

  useEffect(() => {
    if (initialGame.status === 'ready') return;
    let active = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let status: PublicGame['status'] = initialGame.status;
    let failedSince: number | null = status === 'failed' ? Date.now() : null;

    const schedule = () => {
      const delay = nextGameStatusPoll(status, failedSince, Date.now());
      if (active && delay !== null) timeout = setTimeout(poll, delay);
    };
    const poll = async () => {
      try {
        const response = await fetch(`/api/games/${encodeURIComponent(initialGame.id)}`, {
          cache: 'no-store',
        });
        if (response.ok) {
          const payload = (await response.json()) as { game: PublicGame };
          if (!active) return;
          setGame(payload.game);
          status = payload.game.status;
          failedSince = status === 'failed' ? (failedSince ?? Date.now()) : null;
        }
      } catch {
        // A missed poll is harmless; generation continues on the cabinet.
      }
      schedule();
    };

    timeout = setTimeout(poll, status === 'failed' ? FAILED_POLL_MS : 1500);
    return () => {
      active = false;
      if (timeout) clearTimeout(timeout);
    };
  }, [initialGame.id, initialGame.status]);

  if (game.status === 'ready' && game.spec)
    return <GameView game={game} spec={game.spec} viewer={viewer} />;

  return (
    <div className={`portal-status portal-status-${game.status}`} aria-live="polite">
      <div className="portal-status-line">
        <span className="portal-status-dot" aria-hidden="true" />
        <span>{STATUS_LABELS[game.status]}</span>
      </div>
      <h1>
        {game.title ??
          (game.status === 'queued' ? 'Your game has a home.' : 'Sparkade is building.')}
      </h1>
      <p className="portal-message">{game.message}</p>
      {game.status === 'ready' ? (
        <p className="portal-note">
          The cabinet build is complete, but its browser-play data has not synced yet.
        </p>
      ) : game.status === 'failed' ? (
        <p className="portal-note">
          Ask at the Sparkade kiosk to retry. This page keeps the same link and updates by itself.
        </p>
      ) : (
        <div className="portal-progress" aria-label="Generation in progress">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
      )}
      <p className="portal-updated">
        From {game.kioskName} · Stage: {game.stage.replaceAll('-', ' ')} · updated{' '}
        <time dateTime={game.updatedAt}>{game.updatedAt.slice(11, 16)} UTC</time>
      </p>
    </div>
  );
}
