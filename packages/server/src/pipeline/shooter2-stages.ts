// How each level of a V2 vertical shooter is flown, worked out from the levels
// the design's own level pass wrote. That pass writes waves for the first
// shooter's five enemies, checked by its lint; this keeps its order and its
// mix, and turns three levels of the same game into three that differ:
//
// - every level is faster than the last, and its gun platforms fire more;
// - levels 2 and 3 each bring an enemy the player has not met, and level 3
//   brings the other one back;
// - one of them may have lightning, each its own weather and low cloud.
//
// The numbers are those of the trial levels played by hand (2026-12-22).
import type {
  Difficulty,
  HShooterSpec,
  Shooter2Spec,
  ShooterPickupType,
  ShooterSpec,
  ShooterStage,
  StageWave,
} from '@sparkade/shared';
import type { Shooter2Newcomer } from '../assets/shooter2-cast';
import {
  SHOOTER2_LEVELS,
  shooter2Newcomers,
  type Shooter2Level,
  type Shooter2World,
} from './shooter2-world';

export interface StageShape {
  durationS: number;
  pace: number;
  volley: number;
  /** How many of the level's own waves are flown: at least, at most. */
  waves: readonly [number, number];
  pickups: number;
  /** More guns fire at once later on, so each fires less often. */
  fire: number;
  mostFire: number;
}
export const SHOOTER2_SHAPES: Readonly<Record<Shooter2Level, StageShape>> = {
  level1: {
    durationS: 78,
    pace: 1,
    volley: 1,
    waves: [12, 14],
    pickups: 3,
    fire: 1,
    mostFire: 1.1,
  },
  level2: {
    durationS: 88,
    pace: 1.18,
    volley: 2,
    waves: [12, 14],
    pickups: 5,
    fire: 0.8,
    mostFire: 0.8,
  },
  level3: {
    durationS: 94,
    pace: 1.36,
    volley: 3,
    waves: [10, 12],
    pickups: 6,
    fire: 0.7,
    mostFire: 0.8,
  },
};
const EASE: Readonly<Record<Difficulty, { pace: number; volley: number }>> = {
  chill: { pace: 0.92, volley: -1 },
  standard: { pace: 1, volley: 0 },
  spicy: { pace: 1.07, volley: 0 },
};

/** When a newcomer comes, as a part of the level, and how many at once. */
type Entry = readonly [at: number, count: 1 | 2];
const ENTRIES: Readonly<
  Record<
    Shooter2Newcomer,
    { first: readonly Entry[]; lead: readonly Entry[]; back: readonly Entry[] }
  >
> = {
  minelayer: {
    first: [
      [0.09, 1],
      [0.28, 1],
      [0.52, 2],
      [0.78, 2],
      [0.94, 1],
    ],
    lead: [
      [0.12, 1],
      [0.38, 2],
      [0.65, 2],
      [0.92, 2],
    ],
    back: [
      [0.5, 2],
      [0.84, 2],
    ],
  },
  lancer: {
    first: [
      [0.12, 1],
      [0.38, 1],
      [0.64, 1],
      [0.88, 2],
    ],
    lead: [
      [0.14, 1],
      [0.39, 1],
      [0.66, 2],
      [0.92, 2],
    ],
    back: [
      [0.51, 1],
      [0.8, 1],
    ],
  },
};
/** Each takes a while to be dealt with: no other wave comes in that time. */
const ROOM: Readonly<Record<Shooter2Newcomer, number>> = { minelayer: 4, lancer: 5.5 };

const round = (t: number) => Math.round(t * 10) / 10;

function newcomerWaves(
  kind: Shooter2Newcomer,
  entries: readonly Entry[],
  shape: StageShape,
): StageWave[] {
  return entries.map(([at, count]) => ({
    t: round(at * shape.durationS),
    enemyType: kind,
    count,
    formation: 'line',
    path: 'hold',
    // Two at a time are each easier than one alone.
    hp: kind === 'minelayer' ? 22 : count === 1 ? 56 : 44,
    fireRate: 0,
  }));
}

/** As many of the level's own waves as fit, in their order. */
function ownWaves(waves: ShooterSpec['levels'][number]['waves'], shape: StageShape): StageWave[] {
  const [least, most] = shape.waves;
  const count = Math.min(most, waves.length);
  const kept: StageWave[] = Array.from({ length: count }, (_, n) => {
    const wave = waves[Math.round((n * (waves.length - 1)) / Math.max(1, count - 1))]!;
    return {
      ...wave,
      count: Math.min(8, wave.count),
      fireRate: Math.min(shape.mostFire, wave.fireRate * shape.fire),
    };
  });
  // Too few to fill the level: light ones in between.
  const formations = ['vee', 'line', 'arc'] as const;
  for (let n = 0; kept.length < least; n++)
    kept.splice(Math.min(kept.length, n * 2 + 1), 0, {
      t: 0,
      enemyType: 'popcorn',
      count: 5 + (n % 2),
      formation: formations[n % 3]!,
      path: n % 2 ? 'sweep' : 'dive',
      hp: 1,
      fireRate: 0.4,
    });
  return kept;
}

/** Waves spread evenly over the time the newcomers leave free. */
function spread(own: StageWave[], newcomers: readonly StageWave[], shape: StageShape): StageWave[] {
  const step = 0.1;
  const free: number[] = [];
  for (let t = 3; t <= shape.durationS - 6; t += step)
    if (
      newcomers.every(
        (wave) => t < wave.t - 3 || t > wave.t + ROOM[wave.enemyType as Shooter2Newcomer],
      )
    )
      free.push(t);
  return own.map((wave, n) => ({
    ...wave,
    t: round(free[Math.round((n * (free.length - 1)) / Math.max(1, own.length - 1))]!),
  }));
}

function pickupsFor(
  given: ShooterSpec['levels'][number]['pickups'],
  shape: StageShape,
): ShooterStage['pickups'] {
  const weapon = given.find(({ type }) => type === 'rapid' || type === 'spread')?.type ?? 'rapid';
  const help = ['shield', 'bomb'] as const satisfies readonly ShooterPickupType[];
  return Array.from({ length: shape.pickups }, (_, n) => ({
    t: round(6 + (n * (shape.durationS - 20)) / Math.max(1, shape.pickups - 1)),
    type: n === 0 ? weapon : help[(n - 1) % 2]!,
  }));
}

export function shooter2Stage(
  spec: Pick<ShooterSpec | HShooterSpec, 'levels' | 'difficulty'>,
  level: Shooter2Level,
  world: Pick<Shooter2World, 'newcomer' | 'sky' | 'lightning'>,
  shape: StageShape = SHOOTER2_SHAPES[level],
): ShooterStage {
  const from = spec.levels[SHOOTER2_LEVELS.indexOf(level)]!;
  const { level2, level3 } = shooter2Newcomers(world);
  const newcomers =
    level === 'level1'
      ? []
      : level === 'level2'
        ? newcomerWaves(level2, ENTRIES[level2].first, shape)
        : [
            ...newcomerWaves(level3, ENTRIES[level3].lead, shape),
            ...newcomerWaves(level2, ENTRIES[level2].back, shape),
          ];
  const ease = EASE[spec.difficulty ?? 'standard'];
  const { weather, cloud } = world.sky[level];
  return {
    durationS: shape.durationS,
    waves: [...spread(ownWaves(from.waves, shape), newcomers, shape), ...newcomers].sort(
      (a, b) => a.t - b.t,
    ),
    pickups: pickupsFor(from.pickups, shape),
    pace: Math.round(shape.pace * ease.pace * 100) / 100,
    volley: Math.max(1, shape.volley + ease.volley),
    ...(world.lightning === level
      ? {
          strikes:
            level === 'level3'
              ? { fromS: 9, everyS: [7.5, 3.8] as const }
              : { fromS: 12, everyS: [9, 5.5] as const },
        }
      : {}),
    ...(cloud >= 0.05 ? { cloud } : {}),
    weather,
  };
}

/** What a shooter's spec needs to be flown as a shooter2. */
export function shooter2Flight(
  spec: Pick<ShooterSpec, 'levels' | 'difficulty'>,
  world: Pick<Shooter2World, 'newcomer' | 'sky' | 'lightning' | 'sizes'>,
): Shooter2Spec['flight'] {
  return {
    sizes: world.sizes,
    bossWeather: world.sky.boss.weather,
    stages: {
      level1: shooter2Stage(spec, 'level1', world),
      level2: shooter2Stage(spec, 'level2', world),
      level3: shooter2Stage(spec, 'level3', world),
    },
  };
}
