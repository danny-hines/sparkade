// fighter2: today's fighter seen up close, with painted fighters who each move
// in their own way, in a wide painted arena for every bout. The rules are the
// fighter's own (fighter/game.ts). Never offered (see DEV_ARCHETYPE_IDS);
// generated only with the fighter2 generation setting on, as a fighter, and
// stored as fighter2. A stored one plays its own art
// (packages/web/src/stored-fighter2.ts); without it there is nobody to show, so
// unlike the V2 shooters it has no plainer form to fall back to.
import type { Fighter2Spec, FighterSpec, RuntimeGameSpec } from '@sparkade/shared';
import type { Archetype } from '../types';
import { fighter } from '../fighter/index';
import { createFighterGame } from '../fighter/game';
import { PaintedFight, type PaintedFightArt } from './painted-fight';

/** The same fight for painted fighters. The arenas are painted with their own
 * light and haze: the pixel game's tint and fog would only wash them out. */
export const toFighter2Spec = ({ weather, ...spec }: FighterSpec): Fighter2Spec => ({
  ...spec,
  archetype: 'fighter2',
  lighting: 'none',
  ...(weather ? { weather: weather === 'fog' ? 'none' : weather } : {}),
});
const asFighterSpec = (spec: RuntimeGameSpec): FighterSpec =>
  ({ ...spec, archetype: 'fighter' }) as FighterSpec;

/** What keeps the V1 fighters' small pixel figures apart. The painted ones are
 * told apart by the people they are, whom these numbers do not describe. */
const V1_LOOKS = new Set([
  'FIGHT_COLOR_CLASH',
  'FIGHT_STYLE_CLASH',
  'FIGHT_OUTFIT_VARIETY',
  'FIGHT_BOSS_COLOR',
  'FIGHT_BOSS_STYLE',
]);

export function fighter2Archetype(art?: PaintedFightArt): Archetype {
  return {
    ...fighter,
    id: 'fighter2',
    ...(art ? { painted: true } : {}),
    create: (engine, spec) => {
      if (!art) throw new Error('This fight’s painted fighters could not be loaded');
      return createFighterGame(engine, asFighterSpec(spec), new PaintedFight(engine, art));
    },
    lint: (spec) => fighter.lint(asFighterSpec(spec)).filter(({ code }) => !V1_LOOKS.has(code)),
    estimateDurationS: (spec) => fighter.estimateDurationS(asFighterSpec(spec)),
  };
}

export const fighter2: Archetype = /* @__PURE__ */ fighter2Archetype();

export type { PaintedArena, PaintedFightArt, PaintedFighter } from './painted-fight';
export { standingAs, statureOf, type Stature } from './stature';
export { FIGHT_SOUND_MARK_S, type FightBlow, type FightCry, type FightSoundBank } from './sounds';
export {
  castMoves,
  movesOf,
  temperOf,
  versionName,
  versionsOf,
  MOVE_SLOTS,
  type CastMember,
  type FighterTemper,
  type MannequinBody,
  type MoveMix,
  type MoveSlot,
} from './versions';
