// shooter2: today's vertical shooter with a painted ship that leans and rolls,
// painted ground, a painted cast, and levels that each play their own way (see
// ../shooter/stages.ts). Never offered (see DEV_ARCHETYPE_IDS); generated only
// with the shooter2 generation setting on, as a shooter, and stored as
// shooter2. A stored one plays its own art (packages/web/src/stored-shooter2.ts).
import type {
  LintError,
  RuntimeGameSpec,
  Shooter2Spec,
  ShooterSpec,
  ShooterStage,
} from '@sparkade/shared';
import type { Archetype } from '../types';
import { shooter } from '../shooter/index';
import { createShooterGame, type ShooterV2Art } from '../shooter/game';

/** The painted half of a shooter2 game. How it plays is in its spec. */
export type Shooter2Art = Omit<ShooterV2Art, 'stages' | 'sizes'>;

/** A shooter's spec as a shooter2's: its fields, plus how it is flown. The
 * paintings have their own light, so no tint is laid over them. */
export function toShooter2Spec(spec: ShooterSpec, flight: Shooter2Spec['flight']): Shooter2Spec {
  return { ...spec, archetype: 'shooter2', lighting: 'none', flight };
}
function asShooterSpec(spec: RuntimeGameSpec): ShooterSpec {
  const { flight: _flight, ...shared } = spec as Shooter2Spec;
  return { ...shared, archetype: 'shooter' };
}

/** What is wrong with a stage beyond its schema; an hshooter2's are checked the
 * same way. */
export function lintStage(stage: ShooterStage, path: string): LintError[] {
  const problems: LintError[] = [];
  const say = (code: string, at: string, message: string) =>
    problems.push({ code, path: `${path}/${at}`, message });
  stage.waves.forEach((wave, n) => {
    if (n > 0 && wave.t < stage.waves[n - 1]!.t)
      say('FLIGHT_WAVES_UNSORTED', `waves/${n}/t`, 'wave timestamps must be sorted ascending');
    if (wave.t > stage.durationS - 1)
      say('FLIGHT_WAVE_AFTER_END', `waves/${n}/t`, `the level ends at ${stage.durationS}s`);
    // Each of these fills the width of the screen with something to avoid.
    if ((wave.enemyType === 'minelayer' || wave.enemyType === 'lancer') && wave.count > 2)
      say('FLIGHT_TOO_MANY', `waves/${n}/count`, `at most two of ${wave.enemyType} at a time`);
  });
  return problems;
}

/** The registry entry. Without `art` (nothing loaded it) the game is played
 * with a shooter's own drawings, as a shooter. */
export function shooter2Archetype(art?: Shooter2Art): Archetype {
  return {
    ...shooter,
    id: 'shooter2',
    painted: true,
    create: (engine, spec) =>
      createShooterGame(
        engine,
        asShooterSpec(spec),
        art ? { ...art, ...(spec as Shooter2Spec).flight } : null,
      ),
    lint: (spec) => [
      ...shooter.lint(asShooterSpec(spec)),
      ...Object.entries((spec as Shooter2Spec).flight.stages).flatMap(([level, stage]) =>
        lintStage(stage, `/flight/stages/${level}`),
      ),
    ],
    estimateDurationS: (spec) => shooter.estimateDurationS(asShooterSpec(spec)),
    // One label for all four directions, which the help cards show as one row.
    controlHelpFor: (spec) =>
      shooter.controlHelpFor!(asShooterSpec(spec)).map((row) =>
        art && row.label === 'Move' ? { ...row, label: 'Move (double-tap: roll)' } : row,
      ),
  };
}

export const shooter2: Archetype = /* @__PURE__ */ shooter2Archetype();
