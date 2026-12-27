// hshooter2: today's horizontal shooter flown through painted caves, with a
// painted ship in profile, a painted cast, and levels that each play their own
// way. Never offered (see DEV_ARCHETYPE_IDS); generated only with the hshooter2
// generation setting on, as an hshooter, and stored as hshooter2. A stored one
// plays its own art (packages/web/src/stored-hshooter2.ts). One whose art could
// not be loaded is played as the hshooter it was designed as, through a plain
// corridor (plain-walls.ts).
import type {
  HShooter2Spec,
  HShooterSpec,
  LintError,
  RuntimeGameSpec,
  ShooterStage,
} from '@sparkade/shared';
import type { Archetype } from '../types';
import { hshooter } from '../hshooter/index';
import { lintHShooter } from '../hshooter/lint';
import { lintStage } from '../shooter2/index';
import { createHShooter2Game, type HShooter2Art } from './game';
import { plainWalls } from './plain-walls';

export type { HShooter2Art } from './game';

/** What is wrong with an hshooter that is to be made as an hshooter2. */
export const lintHShooter2Design = (spec: HShooterSpec): LintError[] =>
  lintHShooter(spec, { walls: false });

/** A horizontal shooter's spec as an hshooter2's: its fields, plus how it is
 * flown. The paintings have their own light, so no tint is laid over them. */
export function toHShooter2Spec(
  spec: HShooterSpec,
  flight: HShooter2Spec['flight'],
): HShooter2Spec {
  return {
    ...spec,
    archetype: 'hshooter2',
    lighting: 'none',
    levels: spec.levels.map((level) => ({ ...level, ...plainWalls(level) })),
    flight,
  };
}
function asHShooterSpec(spec: RuntimeGameSpec): HShooterSpec {
  const { flight: _flight, ...shared } = spec as HShooter2Spec;
  return { ...shared, archetype: 'hshooter' };
}

/** Seconds of play: the levels' own time, and the boss as hshooter counts it. */
function estimateS(spec: RuntimeGameSpec): number {
  const { flight, levels, boss } = spec as HShooter2Spec;
  const flown = Object.values(flight.stages).reduce((sum, stage) => sum + stage.durationS, 0);
  const designed = levels.reduce((sum, level) => sum + level.durationS, 0);
  return hshooter.estimateDurationS(asHShooterSpec(spec)) - designed + flown + boss.pods * 3;
}

export function hshooter2Archetype(art?: HShooter2Art): Archetype {
  return {
    ...hshooter,
    id: 'hshooter2',
    ...(art ? { painted: true } : {}),
    create: (engine, spec) =>
      art
        ? createHShooter2Game(engine, spec as HShooter2Spec, art, estimateS(spec))
        : hshooter.create(engine, asHShooterSpec(spec)),
    lint: (spec) => [
      ...lintHShooter2Design(asHShooterSpec(spec)),
      ...Object.entries((spec as HShooter2Spec).flight.stages).flatMap(([level, stage]) =>
        lintStage(stage as ShooterStage, `/flight/stages/${level}`),
      ),
    ],
    estimateDurationS: estimateS,
  };
}

export const hshooter2: Archetype = /* @__PURE__ */ hshooter2Archetype();
