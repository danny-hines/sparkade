// Dev only: a painted fight read from a folder on this computer (Vite's dev
// server serves the repository's files under /@fs/), for the playtest page:
// ?dev=playtest&bout=<folder>. The folder holds game.json (a fighter spec),
// fight.json (who is who, and the arena's floor), each fighter's sheet, frames
// and face, the arena, and its recorded music. A folder with "library": true
// holds the mannequins with every version of every move instead: `&cast=<n>`
// deals the two of them their moves.
import {
  castMoves,
  movesOf,
  MOVE_SLOTS,
  fighter2Archetype,
  temperOf,
  versionName,
  type Archetype,
  type MannequinBody,
  type MoveMix,
  type PaintedFighter,
} from '@sparkade/archetypes';
import type { RecordedTrackName } from '@sparkade/engine';
import type { FighterFrame, FighterMoves, FighterSpec } from '@sparkade/shared';
import type { RecordedMusic } from './recorded-music';

async function picture(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

async function json<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok || !response.headers.get('content-type')?.includes('json'))
    throw new Error(`No fight trial file at ${url}`);
  return (await response.json()) as T;
}

export interface FightTrial {
  spec: FighterSpec;
  archetype: Archetype;
  music: RecordedMusic;
  /** The player's face, for the story cards. */
  portrait: CanvasImageSource | null;
  /** Mannequins only: which moves the player and the opponent were dealt. */
  dealt: { number: number; names: { p: string; o: string } } | null;
}

/** A mannequin in one colour, with the frames its mix is made of. */
function mannequin(
  sheet: HTMLImageElement,
  face: HTMLImageElement,
  frames: Record<string, FighterFrame>,
  mix: MoveMix,
  colour: string,
): PaintedFighter {
  const groups = ['shared', ...MOVE_SLOTS.map((slot) => `${slot}.${mix[slot]}`)];
  const own = Object.entries(frames).flatMap(([key, frame]) => {
    const [group, name] = key.split('/') as [string, string];
    return groups.includes(group) ? [[name, frame] as const] : [];
  });
  return {
    sheet: tinted(sheet, colour),
    face: whole(tinted(face, colour)),
    frames: Object.fromEntries(own),
    moves: movesOf(mix),
  };
}

/** The trials keep the face in a picture of its own. */
const whole = (image: HTMLImageElement | HTMLCanvasElement) => ({
  image,
  x: 0,
  y: 0,
  size: image.width,
});

function tinted(image: HTMLImageElement, colour: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(image, 0, 0);
  return canvas;
}

const namesOf = (mix: MoveMix) =>
  MOVE_SLOTS.map((slot) => versionName(mix.body, slot, mix[slot])).join(' · ');

/** `pick`: versions to use whatever the deal, "p.stance:dance,o.kickHigh:axe". */
export async function loadFightTrial(folder: string, cast = 1, pick = ''): Promise<FightTrial> {
  if (!import.meta.env.DEV) throw new Error('The fight trials run on the dev server only.');
  const base = `/@fs${folder.replace(/\/$/, '')}`;
  const about = await json<{
    library?: boolean;
    player: string;
    opponent: string;
    arena: { floorTop: number; feet: number };
    music: RecordedTrackName[];
  }>(`${base}/fight.json`);
  const fighter = async (name: string): Promise<PaintedFighter> => {
    const [sheet, face, parts] = await Promise.all([
      picture(`${base}/${name}.webp`),
      picture(`${base}/${name}-face.webp`),
      json<{ frames: Record<string, FighterFrame>; moves: FighterMoves }>(`${base}/${name}.json`),
    ]);
    return { sheet, face: whole(face), ...parts };
  };
  let dealt: FightTrial['dealt'] = null;
  const fighters = async (): Promise<[PaintedFighter, PaintedFighter]> => {
    if (!about.library) return Promise.all([fighter(about.player), fighter(about.opponent)]);
    const { player, boss } = await json<FighterSpec>(`${base}/game.json`);
    const heavy = pick.includes('o.body:heavy') || (!pick.includes('o.body:') && cast % 3 === 0);
    const mixes = castMoves(cast, { temper: temperOf(player) }, [
      { temper: temperOf(boss), heavy },
    ]) as [MoveMix, MoveMix];
    for (const [, side, slot, id] of pick.matchAll(/([po])\.(\w+):(\w+)/g))
      if (slot !== 'body') Object.assign(mixes[side === 'p' ? 0 : 1], { [slot!]: id });
    dealt = { number: cast, names: { p: namesOf(mixes[0]), o: namesOf(mixes[1]) } };
    const of = async (mix: MoveMix, colour: string) => {
      const body: MannequinBody = mix.body;
      const [sheet, face, parts] = await Promise.all([
        picture(`${base}/${body}.webp`),
        picture(`${base}/${body}-face.webp`),
        json<{ frames: Record<string, FighterFrame> }>(`${base}/${body}.json`),
      ]);
      return mannequin(sheet, face, parts.frames, mix, colour);
    };
    return Promise.all([of(mixes[0], '#7fe0e8'), of(mixes[1], '#ff9f86')]);
  };
  const [spec, [p, o], image, tracks] = await Promise.all([
    json<FighterSpec>(`${base}/game.json`),
    fighters(),
    picture(`${base}/arena.webp`),
    Promise.all(
      about.music.map(
        async (track) =>
          [track, await (await fetch(`${base}/music-${track}.wav`)).arrayBuffer()] as const,
      ),
    ),
  ]);
  return {
    spec,
    music: Object.fromEntries(tracks),
    portrait: p.face?.image ?? null,
    dealt,
    archetype: fighter2Archetype({
      player: p,
      bouts: [
        {
          fighter: o,
          arena: { image, width: image.naturalWidth, height: image.naturalHeight, ...about.arena },
        },
      ],
    }),
  };
}
