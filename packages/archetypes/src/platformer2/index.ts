// platformer2: today's platformer, unchanged in play, with its hero drawn from
// a player-library character sheet. Never offered (see DEV_ARCHETYPE_IDS);
// generated only by a local server with the platformer2 generation setting
// on. A stored platformer2 game plays its own hero sheet
// (packages/web/src/platformer2-hero.ts).
import {
  DISPLAY_SCALE,
  type Platformer2Spec,
  type PlatformerSpec,
  type RuntimeGameSpec,
} from '@sparkade/shared';
import type { EngineContext, GameInstance } from '@sparkade/engine';
import type { Archetype } from '../types';
import { platformer } from '../platformer/index';
import { createPlatformerGame } from '../platformer/game';
import type { PaintedTerrainSource } from '../platformer/painted-terrain';
import { platformerPlayerBody, platformerWorldScale } from '../platformer/geometry';
import { createSheetHeroRenderer, type SheetHeroRenderer } from './renderer';
import { BUILTIN_HERO_MANIFEST, BUILTIN_HERO_SHEET } from './builtin-hero.generated';
import type { HeroCharacter } from './manifest';
import { loadHeroImage } from './load';

/** The two-pixel overlap today's hero art has with the visible ground cap. */
const GROUND_OVERLAP = 2;

/** A platformer spec as a platformer2 spec, and back: the fields are the same. */
export function toPlatformer2Spec(spec: PlatformerSpec): Platformer2Spec {
  return { ...spec, archetype: 'platformer2' };
}
function asPlatformerSpec(spec: RuntimeGameSpec): PlatformerSpec {
  return { ...(spec as Platformer2Spec), archetype: 'platformer' };
}

/** How tall the standing hero should be on the canvas, in canvas pixels, for
 * this spec: about today's hero height, at the game's own pixel density. */
export function platformer2HeroTargetPixels(spec: PlatformerSpec | Platformer2Spec): number {
  const body = platformerPlayerBody(spec.playerHeightTiles, spec.platformerScale);
  const pixelsPerWorld =
    DISPLAY_SCALE * platformerWorldScale(spec.playerHeightTiles, spec.platformerScale);
  return (body.h + GROUND_OVERLAP) * pixelsPerWorld;
}

/** The built-in hero: the plain mannequin body with its magenta ball head. */
export function builtinHeroCharacter(): HeroCharacter {
  return {
    manifest: BUILTIN_HERO_MANIFEST,
    sheet:
      typeof Image === 'undefined'
        ? new Promise<CanvasImageSource>(() => undefined)
        : loadHeroImage(BUILTIN_HERO_SHEET),
    scale: 1,
  };
}

/** The hero to draw, or where to read it: a function is read again at each
 * level start, so a hero whose art is finished while the game runs (see the
 * web's late-art.ts) is shown from the next level on. */
export type HeroSource = HeroCharacter | (() => HeroCharacter);

/** A sheet renderer that starts over with the source's hero when, at a level
 * start, that is no longer the one it draws. */
function createHeroRenderer(source: HeroSource): SheetHeroRenderer {
  if (typeof source !== 'function') return createSheetHeroRenderer(source);
  let shown = source();
  let inner = createSheetHeroRenderer(shown);
  return {
    step: (state, dt) => inner.step(state, dt),
    draw: (ctx, state, camX, camY) => inner.draw(ctx, state, camX, camY),
    muzzle: (state, dt) => inner.muzzle(state, dt),
    get current() {
      return inner.current;
    },
    get foot() {
      return inner.foot;
    },
    get runCycle() {
      return inner.runCycle;
    },
    refresh() {
      const next = source();
      if (next === shown) return;
      shown = next;
      inner = createSheetHeroRenderer(next);
    },
  };
}

export function createPlatformer2Game(
  engine: EngineContext,
  spec: RuntimeGameSpec,
  character: HeroSource = builtinHeroCharacter(),
  terrain?: PaintedTerrainSource,
): GameInstance {
  const hero = createHeroRenderer(character);
  const game = createPlatformerGame(engine, asPlatformerSpec(spec), {
    hero,
    ...(terrain ? { terrain } : {}),
  });
  // Read-only, for captures (`--trace ...,heroAnim,heroFrame,heroFootX,heroFootY`):
  // the animation and 0-based frame the hero renderer shows now, and in world
  // units the planted foot's x and the lowest drawn row's bottom edge of that
  // frame (null when unknown; see SheetHeroRenderer.foot). Play never reads them.
  Object.defineProperties(game, {
    heroAnim: { get: () => hero.current.animation },
    heroFrame: { get: () => hero.current.frame },
    heroFootX: { get: () => hero.foot.x },
    heroFootY: { get: () => hero.foot.y },
  });
  return game;
}

/** The registry entry, with the built-in hero, or with `character` when given;
 * with `terrain`, a level that has a painting draws it in place of its ground
 * and platform tiles. */
export function platformer2Archetype(
  character?: HeroSource,
  terrain?: PaintedTerrainSource,
): Archetype {
  return {
    ...platformer,
    id: 'platformer2',
    create: (engine, spec) => createPlatformer2Game(engine, spec, character, terrain),
    lint: (spec) => platformer.lint(asPlatformerSpec(spec)),
    estimateDurationS: (spec) => platformer.estimateDurationS(asPlatformerSpec(spec)),
    controlHelpFor: (spec) => platformer.controlHelpFor!(asPlatformerSpec(spec)),
  };
}

// Pure, so production bundles that never boot platformer2 drop it and its sheet.
export const platformer2: Archetype = /* @__PURE__ */ platformer2Archetype();

export { createSheetHeroRenderer, type SheetHeroRenderer } from './renderer';
export { BUILTIN_PLAIN_HERO, loadBuiltinPlainHero } from './builtin-plain';
export {
  checkHeroSheetSize,
  compositeHeroLayers,
  heroSheetSizeNeeded,
  loadBuiltinHero,
  loadHeroImage,
  loadHeroOrBuiltin,
  loadHeroSheet,
  type HeroLoadResult,
} from './load';
export {
  HERO_ANIMATIONS,
  chooseHeroSheetScale,
  heroAnimationSpec,
  heroLayerPaths,
  heroManifestFromBody,
  heroSheetFile,
  parseHeroManifest,
  type HeroAnimation,
  type HeroAnimationSpec,
  type HeroCharacter,
  type HeroFoot,
  type HeroManifest,
} from './manifest';
export {
  advanceHeroClock,
  heroFrameIndex,
  pickHeroAnimation,
  type HeroAnimationInput,
  type HeroClock,
} from './animation';
