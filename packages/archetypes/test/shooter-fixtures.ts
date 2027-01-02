// Both painted shooters with pictures nobody looks at, and an engine that only
// remembers what it was told.
import type { EngineContext, InputSnapshot } from '@sparkade/engine';
import {
  LOGICAL_BUTTONS,
  type HShooter2Spec,
  type HShooterSpec,
  type HShooterStage,
  type LogicalButton,
  type Shooter2Spec,
  type ShooterSpec,
  type StageWave,
} from '@sparkade/shared';
import { toHShooter2Spec, type HShooter2Art } from '../src/hshooter2/index';
import { CAVE_H, CAVE_STYLES, caveShape, chamberShape, shapeRock } from '../src/hshooter2/cave';
import type { WallForm } from '../src/hshooter2/wall-forms';
import { toShooter2Spec, type Shooter2Art } from '../src/shooter2/index';
import { CAST_LATER, CAST_THINGS } from '../src/shooter/cast';
import golden from '../../generation/golden/golden-hshooter.json';
import goldenVertical from '../../generation/golden/golden-shooter.json';
import { goldenPlatformerSpec, stubEngine } from './platformer2-fixtures';

export const DT = 1 / 60;
export const input = (...held: LogicalButton[]) =>
  Object.fromEntries(
    LOGICAL_BUTTONS.map((button) => [
      button,
      { held: held.includes(button), pressed: false, released: false },
    ]),
  ) as InputSnapshot;

/** Pictures nobody looks at. */
export const canvas = (width = 60, height = 30) => {
  const context: unknown = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'getImageData'
          ? (...box: number[]) => ({
              data: new Uint8ClampedArray(box[2]! * box[3]! * 4).fill(255),
              width: box[2],
              height: box[3],
            })
          : key === 'createImageData'
            ? (width: number, height: number) => ({
                data: new Uint8ClampedArray(width * height * 4),
                width,
                height,
              })
            : key === 'createRadialGradient' || key === 'createLinearGradient'
              ? () => ({ addColorStop: () => undefined })
              : () => undefined,
      set: () => true,
    },
  );
  return { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
};
export const WIDTH = 2000;
export const strip = (width: number) => ({ width, height: CAVE_H, pieces: [] });
export const cave = (seed: number, style: keyof typeof CAVE_STYLES, form?: WallForm) => ({
  ...strip(WIDTH),
  rock: shapeRock(caveShape(seed, WIDTH, CAVE_STYLES[style], form), 2),
});
export const sideArt = (startAt = 0, form?: WallForm): HShooter2Art => ({
  ship: { image: canvas(), width: 220, height: 80 },
  cast: {
    atlas: canvas(512, 512),
    frames: Object.fromEntries(
      [...CAST_THINGS, ...CAST_LATER].map((name) => [name, { x: 0, y: 0, w: 72, h: 60 }]),
    ) as unknown as HShooter2Art['cast']['frames'],
    glow: { enemy: '#ff4aa0', player: '#7fe9ff' },
    boss: { stages: [canvas()], w: 420, h: 260, core: { x: 60, y: 130 } },
  },
  caves: {
    level1: cave(1, 'level1', form),
    level2: cave(2, 'level2', form),
    level3: cave(3, 'level3', form),
    boss: { ...strip(1376), rock: shapeRock(chamberShape(4, 1376, form), 2) },
  },
  backdrops: {},
  startAt,
});

export const wave = (t: number, enemyType: StageWave['enemyType'], count: number): StageWave => ({
  t,
  enemyType,
  count,
  formation: 'line',
  path: enemyType === 'kamikaze' ? 'dive' : 'hold',
  hp: enemyType === 'lancer' ? 40 : 2,
  fireRate: 0.6,
});
export const sideStage = (waves: StageWave[]): HShooterStage => ({
  durationS: 20,
  scroll: 62,
  waves,
  pickups: [{ t: 4, type: 'shield' }],
  pace: 1,
  volley: 1,
});
export const sideSpec = (): HShooter2Spec =>
  toHShooter2Spec(
    golden as unknown as HShooterSpec,
    {
      sizes: { ship: 1, enemies: 1 },
      stages: {
        level1: sideStage([wave(2, 'popcorn', 4), wave(8, 'turret', 3)]),
        level2: sideStage([wave(2, 'minelayer', 2), wave(9, 'weaver', 3)]),
        level3: sideStage([wave(2, 'lancer', 2), wave(12, 'kamikaze', 4)]),
      },
    } as unknown as HShooter2Spec['flight'],
  );

export const flyover = (height = 4000) => ({
  width: 1024,
  height,
  pieces: [{ image: canvas(1024, height), height }],
});
/** The same cast, seen from above. */
export const topArt = (startAt = 0): Shooter2Art => ({
  ship: { image: canvas(1056, 100), frameWidth: 88, frameHeight: 100 },
  flyovers: { level1: flyover(), level2: flyover(), level3: flyover() },
  cast: { ...sideArt().cast, bossGround: { ...flyover(2000), loops: true } },
  startAt,
});
export const topSpec = (): Shooter2Spec =>
  toShooter2Spec(
    goldenVertical as unknown as ShooterSpec,
    {
      sizes: { ship: 1, enemies: 1 },
      stages: Object.fromEntries(
        ['level1', 'level2', 'level3'].map((level) => [
          level,
          { durationS: 20, waves: [wave(2, 'popcorn', 4)], pickups: [], pace: 1, volley: 1 },
        ]),
      ),
    } as unknown as Shooter2Spec['flight'],
  );

/** What a shooter asks of the engine, and what it was told. */
export function shooterEngine(more: Partial<EngineContext> = {}) {
  const told = { cards: [] as { title?: string }[][], songs: [] as (string | undefined)[] };
  const parts: Record<string, unknown> = {
    renderer: { juice: 1, button: (name: string) => name },
    rng: {
      next: () => 0.4,
      range: (a: number, b: number) => a + (b - a) * 0.4,
      int: (a: number) => a,
      chance: () => true,
      pick: <T>(of: readonly T[]) => of[0],
    },
    cards: {
      show: (cards: { title?: string }[], done?: () => void) => {
        told.cards.push(cards);
        done?.();
      },
    },
    music: {
      playJingle: () => undefined,
      stopSong: () => undefined,
      playSong: (_song: unknown, track?: string) => void told.songs.push(track),
    },
    ...more,
  };
  const engine: EngineContext = Object.assign(stubEngine(goldenPlatformerSpec()), parts);
  return { engine, told };
}
