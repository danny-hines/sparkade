// How each level of a V2 horizontal shooter is flown: worked out from the
// levels the design's own level pass wrote, as the vertical shooter's are
// (shooter2-stages.ts), with times that fit the caves. A level lasts as long as
// its cave does at the pace it goes by.
import { INTERNAL_WIDTH, type HShooter2Spec, type HShooterSpec } from '@sparkade/shared';
import { STRIP_BLEED } from '@sparkade/archetypes';
import { caveLength } from '../assets/hshooter2-walls';
import { CAVE_STRIPS, type HShooter2World } from './hshooter2-world';
import { SHOOTER2_SHAPES, shooter2Stage, type StageShape } from './shooter2-stages';
import type { Shooter2Level } from './shooter2-world';

/** In a cave there is less room than over open ground, so no level has more
 * waves than the vertical shooter's, and each is a little shorter. */
const SHAPES: Readonly<Record<Shooter2Level, StageShape>> = {
  level1: { ...SHOOTER2_SHAPES.level1, durationS: 78, waves: [12, 13] },
  level2: { ...SHOOTER2_SHAPES.level2, durationS: 74, waves: [10, 11], pickups: 4 },
  level3: { ...SHOOTER2_SHAPES.level3, durationS: 70, waves: [8, 9], pickups: 5 },
};

/** The pace at which a level's cave comes to its end with its last wave. */
export function caveScroll(level: Shooter2Level): number {
  const flown = Math.floor(caveLength(CAVE_STRIPS[level])) - INTERNAL_WIDTH - 2 * STRIP_BLEED - 4;
  return Math.floor((flown / SHAPES[level].durationS) * 10) / 10;
}

/** What an hshooter's spec needs to be flown as an hshooter2. */
export function hshooter2Flight(
  spec: Pick<HShooterSpec, 'levels' | 'difficulty'>,
  world: Pick<HShooter2World, 'newcomer' | 'sky' | 'lightning' | 'sizes'>,
): HShooter2Spec['flight'] {
  const stage = (level: Shooter2Level) => ({
    ...shooter2Stage(spec, level, world, SHAPES[level]),
    scroll: caveScroll(level),
  });
  return {
    sizes: world.sizes,
    bossWeather: world.sky.boss.weather,
    stages: { level1: stage('level1'), level2: stage('level2'), level3: stage('level3') },
  };
}
