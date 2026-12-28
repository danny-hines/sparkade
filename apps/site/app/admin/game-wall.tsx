'use client';

import { useState, type ReactNode } from 'react';
import type { AdminGame } from '@/lib/admin-games';
import { age } from '@/lib/relative-time';
import { gameTypeLabel } from '../components/arcade-ui';
import { Cover } from './cover';
import { useAdminAction } from './feedback';
import { GameSheet } from './game-sheet';
import { setGamesVisibilityAction } from './games/actions';

const PAGE = 60;

const STATE_TAG = {
  making: 'Being made',
  failed: 'Didn’t finish',
  review: 'Waiting for you',
  removed: 'Taken down',
} as const;

export type GameFilter = 'all' | 'public' | 'link' | 'failed';
const FILTERS: Array<[GameFilter, string]> = [
  ['all', 'All'],
  ['public', 'Public'],
  ['link', 'Link only'],
  ['failed', 'Didn’t finish'],
];

function matches(game: AdminGame, show: GameFilter) {
  if (show === 'all') return true;
  if (show === 'failed') return game.state === 'failed';
  return game.state === 'ready' && game.listed === (show === 'public');
}

function GameCard({
  game,
  showMaker,
  picking,
  picked,
  disabled,
  onPress,
}: {
  game: AdminGame;
  showMaker: boolean;
  picking: boolean;
  picked: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const tag = game.state === 'ready' ? (game.listed ? null : 'Link only') : STATE_TAG[game.state];
  return (
    <button
      type="button"
      className="adm-game"
      disabled={disabled}
      aria-pressed={picking ? picked : undefined}
      aria-haspopup={picking ? undefined : 'dialog'}
      onClick={onPress}
    >
      <span className="adm-game-art">
        <Cover src={game.cover}>
          <span className="adm-none">{game.state === 'ready' ? 'No cover' : ''}</span>
        </Cover>
        {tag && <span className={`adm-tag ${game.state}`}>{tag}</span>}
        {picking && <span className="adm-pick" aria-hidden="true" />}
      </span>
      <b>{game.title}</b>
      <small suppressHydrationWarning>
        {showMaker ? game.maker.name : gameTypeLabel(game.type)} · {age(game.createdAt)}
      </small>
    </button>
  );
}

/** Covers that open a side panel. Used wherever admin shows games. */
export function GameGridAdmin({
  games,
  showMaker = true,
  className = 'adm-grid',
  empty,
}: {
  games: AdminGame[];
  showMaker?: boolean;
  className?: string;
  empty?: ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const current = games.find((game) => game.id === open);
  if (!games.length) return <p className="adm-sub">{empty}</p>;
  return (
    <>
      <div className={className}>
        {games.slice(0, shown).map((game) => (
          <GameCard
            key={game.id}
            game={game}
            showMaker={showMaker}
            picking={false}
            picked={false}
            onPress={() => setOpen(game.id)}
          />
        ))}
      </div>
      {games.length > shown && (
        <button type="button" className="adm-btn adm-more" onClick={() => setShown(shown + PAGE)}>
          Show more
        </button>
      )}
      {current && <GameSheet key={current.id} game={current} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Every game, with search and filters that answer as you type. */
export function GameWall({
  games,
  makers,
  initialShow,
  capped,
}: {
  games: AdminGame[];
  makers: {
    kiosks: Array<{ id: string; name: string }>;
    friends: Array<{ id: string; name: string }>;
  };
  initialShow: GameFilter;
  capped: boolean;
}) {
  const [query, setQuery] = useState(''),
    [who, setWho] = useState(''),
    [type, setType] = useState(''),
    [show, setShow] = useState(initialShow),
    [shown, setShown] = useState(PAGE),
    [open, setOpen] = useState<string | null>(null),
    [picking, setPicking] = useState(false),
    [picked, setPicked] = useState<Set<string>>(new Set());
  const { run, pending } = useAdminAction();
  const types = [...new Set(games.map((game) => gameTypeLabel(game.type)))].sort();
  const wanted = query.trim().toLowerCase();
  const found = games.filter(
    (game) =>
      matches(game, show) &&
      (!type || gameTypeLabel(game.type) === type) &&
      (!who || who === `${game.maker.kind}:${game.maker.id}` || who === `${game.maker.kind}:`) &&
      (!wanted || `${game.title} ${game.maker.name} ${game.id}`.toLowerCase().includes(wanted)),
  );
  const current = games.find((game) => game.id === open);
  // Friends decide for their own games, so only cabinet games can be changed together.
  const canPick = (game: AdminGame) => game.maker.kind === 'kiosk' && game.state !== 'removed';
  const stop = () => {
    setPicking(false);
    setPicked(new Set());
  };
  const setVisibility = (visibility: 'listed' | 'unlisted') => {
    const form = new FormData();
    form.set('visibility', visibility);
    for (const id of picked) form.append('gameId', id);
    run(() => setGamesVisibilityAction(form), stop);
  };
  /** Any change to the filters starts again from the top. */
  const filter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setShown(PAGE);
    };
  return (
    <>
      <div className="adm-head">
        <h1>Games</h1>
        <p role="status">
          {found.length === games.length ? games.length : `${found.length} of ${games.length}`}
        </p>
        <button
          type="button"
          className="adm-btn"
          onClick={() => (picking ? stop() : setPicking(true))}
        >
          {picking ? 'Cancel' : 'Select several'}
        </button>
      </div>
      <div className="adm-tools">
        <input
          className="adm-in"
          type="search"
          aria-label="Search games"
          placeholder="Search titles and people"
          value={query}
          onChange={(event) => filter(setQuery)(event.target.value)}
        />
        <select
          className="adm-in"
          aria-label="Made by"
          value={who}
          onChange={(event) => filter(setWho)(event.target.value)}
        >
          <option value="">Made anywhere</option>
          {makers.kiosks.length > 0 && (
            <optgroup label="Kiosks">
              <option value="kiosk:">Any kiosk</option>
              {makers.kiosks.map((kiosk) => (
                <option key={kiosk.id} value={`kiosk:${kiosk.id}`}>
                  {kiosk.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Website">
            {makers.friends.length > 0 && <option value="friend:">Any friend</option>}
            {makers.friends.map((friend) => (
              <option key={friend.id} value={`friend:${friend.id}`}>
                {friend.name}
              </option>
            ))}
            <option value="you:">You</option>
          </optgroup>
        </select>
        <select
          className="adm-in"
          aria-label="Game type"
          value={type}
          onChange={(event) => filter(setType)(event.target.value)}
        >
          <option value="">Every type</option>
          {types.map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
      </div>
      <div className="adm-chips" role="group" aria-label="Show">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="adm-chip"
            aria-pressed={show === value}
            onClick={() => filter(setShow)(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {picking && (
        <p className="adm-sub adm-picking">
          Pick kiosk games to show or hide together. Friends decide for their own.
        </p>
      )}
      {found.length ? (
        <div className={`adm-grid ${picking ? 'picking' : ''}`}>
          {found.slice(0, shown).map((game) => (
            <GameCard
              key={game.id}
              game={game}
              showMaker
              picking={picking && canPick(game)}
              picked={picked.has(game.id)}
              disabled={picking && !canPick(game)}
              onPress={() => {
                if (!picking) return setOpen(game.id);
                const next = new Set(picked);
                if (!next.delete(game.id)) next.add(game.id);
                setPicked(next);
              }}
            />
          ))}
        </div>
      ) : (
        <p className="adm-sub">
          {games.length ? 'Nothing matches. Try fewer filters.' : 'No games yet.'}
        </p>
      )}
      {found.length > shown && (
        <button type="button" className="adm-btn adm-more" onClick={() => setShown(shown + PAGE)}>
          Show more
        </button>
      )}
      {capped && found.length <= shown && (
        <p className="adm-sub adm-more">This is the newest {games.length} games.</p>
      )}
      {picking && picked.size > 0 && (
        <div className="adm-bulk">
          <b>{picked.size} selected</b>
          <button
            type="button"
            className="adm-btn"
            disabled={pending}
            onClick={() => setVisibility('listed')}
          >
            Make public
          </button>
          <button
            type="button"
            className="adm-btn"
            disabled={pending}
            onClick={() => setVisibility('unlisted')}
          >
            Link only
          </button>
        </div>
      )}
      {current && <GameSheet key={current.id} game={current} onClose={() => setOpen(null)} />}
    </>
  );
}
