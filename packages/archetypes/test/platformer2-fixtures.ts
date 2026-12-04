// Shared fixtures for the platformer2 tests (not a test file itself): a hero
// manifest animation entry, the hero state the shared game hands a hero
// renderer, and a platformer game on a stub engine with no art.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOGICAL_BUTTONS, type LogicalButton, type PlatformerSpec } from '@sparkade/shared';
import type { EngineContext, InputSnapshot } from '@sparkade/engine';
import type { PlatformerHeroState } from '../src/platformer/game';

/** One manifest animation entry. */
export const anim = (row: number, frames: number, frameMs = 100, loop = true) => ({
  row,
  frames,
  frameMs,
  loop,
});

/** A hero standing still on the ground, facing right, feet at (100, 200),
 * 4 canvas pixels per world unit; `patch` overrides any of it. */
export const heroState = (patch: Partial<PlatformerHeroState> = {}): PlatformerHeroState => ({
  feetX: 100,
  feetY: 200,
  standingHeight: 30,
  vx: 0,
  vy: 0,
  onGround: true,
  moving: false,
  facing: 1,
  meleeT: 0,
  shotPoseT: 0,
  charge: 0,
  pixelsPerWorld: 4,
  ...patch,
});

/** The buttons in `held` held, nothing pressed or released this step. */
export function input(held: LogicalButton[] = []): InputSnapshot {
  return Object.fromEntries(
    LOGICAL_BUTTONS.map((button) => [
      button,
      { held: held.includes(button), pressed: false, released: false },
    ]),
  ) as InputSnapshot;
}

/** The golden platformer game's spec, as stored. */
export function goldenPlatformerSpec(): PlatformerSpec {
  return JSON.parse(
    readFileSync(join(__dirname, '../../generation/golden/golden-platformer.json'), 'utf8'),
  ) as PlatformerSpec;
}

/** Just enough engine for the platformer to start and step with no art or
 * sound. A test file using it also mocks `createSilhouetteAura` and
 * `makeBackdrop` from '@sparkade/engine'. */
export function stubEngine(spec: PlatformerSpec): EngineContext {
  const noop = () => undefined;
  const sprite = { w: 16, h: 16, frames: [], flipped: [] };
  const image = { width: 64, height: 64 };
  return {
    spec,
    sprites: { byRole: () => sprite, byRef: () => sprite },
    platformerPoses: Object.fromEntries(
      ['idle', 'sideIdle', 'walk1', 'walk2', 'jump'].map((p) => [p, image]),
    ),
    cards: { show: (_cards: unknown, done: () => void) => done() },
    sfx: { play: noop },
    music: { playJingle: noop, playSong: noop, stopSong: noop },
    particles: { burst: noop },
    camera: { x: 0, y: 0, snap: noop, follow: noop },
    rng: { next: () => 0.5, range: (a: number, b: number) => (a + b) / 2 },
    shake: noop,
    hitStop: noop,
  } as unknown as EngineContext;
}
