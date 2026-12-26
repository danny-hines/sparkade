// Dev only: the V2 shooter trials' art, read from a folder on this computer
// (Vite's dev server serves the repository's files under /@fs/), for the
// playtest page: ?dev=playtest&game=<vertical shooter>&flight=<folder>.
import {
  createShooterGame,
  runtimeArchetypes,
  type Archetype,
  type CastFrame,
  type ShooterCastArt,
  type ShooterFlyover,
  type ShooterV2Art,
} from '@sparkade/archetypes';
import type { LikenessAssets, RecordedTrackName } from '@sparkade/engine';
import type { CraftSizes, ShooterSpec, ShooterStage } from '@sparkade/shared';

async function picture(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/** Reads cast.json with its atlas and boss pictures, and ground.json with the
 * boss fight's ground; null for a trial that has no cast. */
async function loadCast(base: string): Promise<ShooterCastArt | null> {
  const response = await fetch(`${base}/cast.json`);
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null;
  const about = (await response.json()) as {
    frames: Record<string, CastFrame>;
    glow: { enemy: string; player: string };
    boss: { w: number; h: number; core: { x: number; y: number }; stages: number };
  };
  const ground = (await (await fetch(`${base}/ground.json`)).json()) as {
    width: number;
    height: number;
    pieces: number;
  };
  const [atlas, stages, pieces] = await Promise.all([
    picture(`${base}/cast.webp`),
    Promise.all(
      Array.from({ length: about.boss.stages }, (_, n) => picture(`${base}/boss-${n}.webp`)),
    ),
    Promise.all(
      Array.from({ length: ground.pieces }, (_, n) => picture(`${base}/ground-${n}.webp`)),
    ),
  ]);
  return {
    atlas,
    frames: about.frames,
    glow: about.glow,
    boss: { ...about.boss, stages },
    bossGround: {
      width: ground.width,
      height: ground.height,
      loops: true,
      pieces: pieces.map((image) => ({ image, height: image.naturalHeight })),
    },
  };
}

/** A file only some trials have. */
async function optional<T>(url: string): Promise<T | null> {
  const response = await fetch(url);
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null;
  return (await response.json()) as T;
}

async function loadFlyover(base: string): Promise<ShooterFlyover | null> {
  const about = await optional<{ width: number; height: number; pieces: number }>(
    `${base}/flyover.json`,
  );
  if (!about) return null;
  const pieces = await Promise.all(
    Array.from({ length: about.pieces }, (_, n) => picture(`${base}/piece-${n}.webp`)),
  );
  return {
    width: about.width,
    height: about.height,
    pieces: pieces.map((image) => ({ image, height: image.naturalHeight })),
  };
}

/** The story beats a trial may have its own picture for. */
const CARDS = {
  intro: 'storyIntro',
  boss: 'storyBoss',
  victory: 'storyVictory',
  defeat: 'storyDefeat',
} as const;

export interface ShooterTrial {
  art: ShooterV2Art;
  /** Story pictures of the craft in this trial, in place of the game's own. */
  story: Partial<Pick<LikenessAssets, (typeof CARDS)[keyof typeof CARDS]>>;
  music: Partial<Record<RecordedTrackName, ArrayBuffer>>;
}

/** Reads a trial's folder: roll.png (nine frames side by side), flyover.json
 * with its pieces (levels 2 and 3 may have their own in `level2` and `level3`),
 * the cast, and game.json with how each level plays, the craft sizes and the
 * recorded music and story cards it has. `wanted` overrides sizes and the level
 * to begin at. */
export async function loadShooterTrial(
  folder: string,
  wanted: { ship?: number; enemies?: number; startAt?: number } = {},
): Promise<ShooterTrial> {
  if (!import.meta.env.DEV) throw new Error('The shooter trials run on the dev server only.');
  const base = `/@fs${folder.replace(/\/$/, '')}`;
  const [ship, first, second, third, cast, plan] = await Promise.all([
    picture(`${base}/roll.png`),
    loadFlyover(base),
    loadFlyover(`${base}/level2`),
    loadFlyover(`${base}/level3`),
    loadCast(base),
    optional<{
      sizes?: Partial<CraftSizes>;
      stages?: Record<string, ShooterStage>;
      music?: RecordedTrackName[];
      cards?: (keyof typeof CARDS)[];
    }>(`${base}/game.json`),
  ]);
  if (!first) throw new Error(`No shooter trial in ${folder}`);
  const music: ShooterTrial['music'] = {};
  await Promise.all(
    (plan?.music ?? []).map(async (track) => {
      const response = await fetch(`${base}/music-${track}.wav`);
      if (response.ok) music[track] = await response.arrayBuffer();
    }),
  );
  const story: ShooterTrial['story'] = {};
  await Promise.all(
    (plan?.cards ?? []).map(async (card) => {
      story[CARDS[card]] = await picture(`${base}/card-${card}.webp`);
    }),
  );
  return {
    music,
    story,
    art: {
      ...(cast ? { cast } : {}),
      ...(plan?.stages ? { stages: plan.stages, bossWeather: 'rain' as const } : {}),
      ship: {
        image: ship,
        frameWidth: ship.naturalWidth / 9,
        frameHeight: ship.naturalHeight,
      },
      flyovers: { level1: first, level2: second ?? first, level3: third ?? first },
      sizes: {
        ...plan?.sizes,
        ...(wanted.ship ? { ship: wanted.ship } : {}),
        ...(wanted.enemies ? { enemies: wanted.enemies } : {}),
      },
      ...(wanted.startAt ? { startAt: wanted.startAt } : {}),
    },
  };
}

export function shooterV2Archetype(art: ShooterV2Art): Archetype {
  return {
    ...runtimeArchetypes.shooter!,
    painted: true,
    create: (engine, spec) => createShooterGame(engine, spec as ShooterSpec, art),
  };
}
