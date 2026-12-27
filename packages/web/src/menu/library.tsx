// The library: one game at a time over the whole screen, the rest in a row
// under it, and the kinds of game under that.
import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { GameListItem } from '@sparkade/shared';
import { api } from '../api';
import { LibraryDemo } from '../screens/library-demo';
import { failureWords, statusWords } from './game-actions';
import { quoted, wrapWords } from './lines';
import { Key } from './making-words';
import { GAME_KINDS, gameKind } from './types';

export const FILTERS = [
  { id: 'all', label: 'ALL' },
  ...GAME_KINDS.map((kind) => ({ id: kind.id as string, label: kind.sign })),
  { id: 'settings', label: 'SETTINGS' },
] as const;
export const SETTINGS_FILTER = FILTERS.length - 1;

/** Games of this kind, those made here first: newest to oldest, then the
 * built-in ones. The server sends the newest first. */
export function inFilter(games: readonly GameListItem[], filter: number): GameListItem[] {
  const id = FILTERS[filter]?.id ?? 'all';
  const some =
    id === 'all' || id === 'settings' ? games : games.filter((game) => gameKind(game)?.id === id);
  return [...some.filter((game) => !game.golden), ...some.filter((game) => game.golden)];
}

const isBuilding = (game: GameListItem) => game.status === 'queued' || game.status === 'generating';

function coverOf(game: GameListItem): string {
  if (isBuilding(game)) return '/generation-placeholder.png';
  return game.cover?.hasKeyArt ? api.coverUrl(game) : FALLBACK;
}
const FALLBACK = '/sparkade-cabinet-fallback.png';

/** A cover for the whole screen. Small ones keep the hard edges of their
 * pixels instead of going soft. */
async function bigCover(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Cover could not be loaded (HTTP ${response.status})`);
  const picture = await createImageBitmap(await response.blob());
  if (picture.width > 640) return picture;
  const large = await createImageBitmap(picture, {
    resizeWidth: picture.width * 3,
    resizeHeight: picture.height * 3,
    resizeQuality: 'pixelated',
  });
  picture.close();
  return large;
}

function BigCover({ game }: { game: GameListItem | null }): ComponentChildren {
  const canvases = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)];
  const front = useRef(-1);
  const url = game && coverOf(game);
  useEffect(() => {
    if (!url) return;
    let off = false;
    // Not every cover on the way, when the player runs along the row.
    const timer = setTimeout(
      () => {
        bigCover(url)
          .catch(() => bigCover(FALLBACK))
          .then(
            (picture) => {
              const at = front.current === 0 ? 1 : 0;
              const canvas = canvases[at]!.current;
              if (off || !canvas) return picture.close();
              canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(picture);
              const under = canvases[1 - at]!.current;
              if (under) under.style.zIndex = '0';
              canvas.style.zIndex = '1';
              if (front.current >= 0) canvas.animate({ opacity: [0, 1] }, 260);
              front.current = at;
            },
            () => {},
          );
      },
      front.current < 0 ? 0 : 130,
    );
    return () => {
      off = true;
      clearTimeout(timer);
    };
  }, [url]);
  return (
    <>
      <canvas ref={canvases[0]} class="menu-big" />
      <canvas ref={canvases[1]} class="menu-big" />
    </>
  );
}

const TILE = 184;
/** Tiles kept beside the chosen one: those in view, and as many as a jump
 * brings in. */
const BEFORE = 7;
const AFTER = 11;

export interface LibraryProps {
  games: GameListItem[];
  /** All games there are, whatever the filter. */
  total: number;
  index: number;
  filter: number;
  /** Peeking in under the machine; or where the buttons go. */
  zone: 'make' | 'row' | 'filters';
  /** Another thing is on top: no game plays itself behind it. */
  covered: boolean;
  onTile: (index: number) => void;
  onFilter: (filter: number) => void;
  onMake: () => void;
}

export function Library(props: LibraryProps): ComponentChildren {
  const { games, index, zone, filter } = props;
  const open = zone !== 'make';
  const game = games[index] ?? null;
  return (
    <>
      <div class="menu-library" aria-hidden={!open}>
        {open ? <BigCover game={game} /> : null}
        {open && game && !props.covered ? (
          <div class="menu-demo" key={game.id}>
            <LibraryDemo
              gameId={game.id}
              ready={game.status === 'ready'}
              archetype={game.archetype}
            />
          </div>
        ) : null}
        <div class="menu-shade" />
        {open ? (
          <>
            <button type="button" tabIndex={-1} class="menu-make-tag" onClick={props.onMake}>
              ▲ MAKE YOUR OWN
            </button>
            {game ? (
              <About game={game} at={index + 1} of={games.length} />
            ) : (
              <NoneYet filter={filter} />
            )}
          </>
        ) : null}
      </div>
      <Row {...props} open={open} />
      <div class="menu-filters" role="tablist" aria-label="Kinds of game">
        {FILTERS.map(({ id, label }, i) => (
          <span
            key={id}
            role="tab"
            aria-selected={i === filter}
            class={`${i === filter ? 'on' : ''} ${i === filter && zone === 'filters' ? 'focused' : ''}`}
            onPointerUp={() => props.onFilter(i)}
          >
            {label}
          </span>
        ))}
      </div>
    </>
  );
}

function About(props: { game: GameListItem; at: number; of: number }): ComponentChildren {
  const { game } = props;
  const failure = failureWords(game);
  const words = failure || (game.idea ? quoted(game.idea) : game.tagline);
  const lines = wrapWords(words, game.idea || failure ? 74 : 79, 2);
  const size = [32, 24].find((px) => game.title.length * px <= 920) ?? 18;
  return (
    <div class="menu-about">
      <h1 style={{ fontSize: size }}>{game.title}</h1>
      <p class="menu-idea">
        {game.idea && !failure ? <b>IDEA</b> : null}
        <span class={failure ? 'bad' : ''}>{lines.join('\n')}</span>
      </p>
      <div class="menu-keys">
        {game.status === 'ready' ? (
          <Key k="A">PLAY</Key>
        ) : isBuilding(game) ? (
          <Key k="A">WATCH</Key>
        ) : game.status === 'failed' ? (
          <Key k="A">TRY AGAIN</Key>
        ) : null}
        <Key k="Y">MAKE ONE LIKE IT</Key>
        <Key k="X">MORE</Key>
        <em>
          {gameKind(game)?.sign}
          {game.topScore
            ? `  BEST ${game.topScore.score.toLocaleString('en-US')} ${game.topScore.initials}`
            : statusWords(game) && `  ${statusWords(game)}`}
        </em>
        <span>
          {props.at} OF {props.of}
        </span>
      </div>
    </div>
  );
}

function NoneYet({ filter }: { filter: number }): ComponentChildren {
  const kind = GAME_KINDS[filter - 1];
  return (
    <div class="menu-about">
      <h1 style={{ fontSize: 24 }}>NONE OF THESE YET</h1>
      <p class="menu-idea">
        <span>MAKE THE FIRST {kind ? kind.sign : 'GAME'}.</span>
      </p>
      <div class="menu-keys">
        <Key k="Y">MAKE ONE</Key>
      </div>
    </div>
  );
}

function Row(props: LibraryProps & { open: boolean }): ComponentChildren {
  const { games, index, open, zone } = props;
  const from = Math.max(0, index - BEFORE);
  return (
    <div class="menu-row">
      <div class="menu-tiles" key={props.filter}>
        {games.slice(from, index + AFTER).map((game, k) => {
          const i = from + k;
          const chosen = open && i === index;
          const x =
            32 + Math.min(index, 1) * TILE + (i - index) * TILE + (open && i > index ? 28 : 0);
          return (
            <div
              key={game.id}
              class={`menu-tile ${chosen ? 'chosen' : ''} ${chosen && zone === 'row' ? 'focused' : ''}`}
              style={{
                transform: `translateX(${x + (chosen ? 14 : 0)}px)${chosen ? ' scale(1.167)' : ''}`,
              }}
              onPointerUp={() => props.onTile(i)}
            >
              <img
                src={coverOf(game)}
                alt={game.title}
                decoding="async"
                draggable={false}
                onError={(event) => {
                  const image = event.currentTarget;
                  if (!image.src.endsWith(FALLBACK)) image.src = FALLBACK;
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
