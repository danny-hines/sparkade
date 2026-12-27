// The bots of the attract mode (GameInstance.pilot), on the built-in games
// without a screen: the games' own rules, and pictures that are only sizes.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  Camera,
  Rng,
  type EngineContext,
  type GameInstance,
  type HeldButtons,
  type InputSnapshot,
} from '@sparkade/engine';
import {
  LOGICAL_BUTTONS,
  requiredPlatformerActionPoses,
  type ArchetypeId,
  type GameSpec,
  type PlatformerSpec,
} from '@sparkade/shared';
import { archetypes } from '../src/index';
import { FlierPilot, type FlierThing, type FlierView } from '../src/shooter/pilot';

const nothing = () => undefined;
const context: unknown = new Proxy(
  {},
  {
    get: (_target, key) => {
      if (key === 'getImageData' || key === 'createImageData')
        return (...box: number[]) => {
          const [width, height] = box.slice(-2) as [number, number];
          return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
        };
      if (key === 'createRadialGradient' || key === 'createLinearGradient')
        return () => ({ addColorStop: nothing });
      return key === 'measureText' ? () => ({ width: 8 }) : nothing;
    },
    set: () => true,
  },
);
const picture = (width = 64, height = 64) =>
  ({
    width,
    height,
    naturalWidth: width,
    naturalHeight: height,
    getContext: () => context,
  }) as unknown as HTMLImageElement;

function start(type: ArchetypeId): { game: GameInstance; spec: GameSpec } {
  const spec = JSON.parse(
    readFileSync(new URL(`../../generation/golden/golden-${type}.json`, import.meta.url), 'utf8'),
  ) as GameSpec;
  const sprite = (size: number) => ({
    w: size,
    h: size,
    frames: [picture(size, size)],
    flipped: [picture(size, size)],
    anims: { idle: [0], walk: [0] },
  });
  const engine = {
    spec,
    attract: true,
    ctx: context,
    sprites: {
      byRole: (role: string) => sprite(role === 'boss' ? 48 : 16),
      byRef: () => sprite(16),
      anim: () => [0],
    },
    ...(type === 'platformer'
      ? {
          platformerPoses: Object.fromEntries(
            [
              'idle',
              'sideIdle',
              'walk1',
              'walk2',
              'jump',
              ...requiredPlatformerActionPoses(spec as PlatformerSpec),
            ].map((pose) => [pose, picture()]),
          ),
        }
      : {}),
    ...(type === 'shooter'
      ? {
          shooterPlayerCraft: picture(),
          shooterBoss: picture(),
          shooterEnemyAtlas: picture(384, 96),
        }
      : {}),
    ...(type === 'hshooter'
      ? {
          hshooterPlayerCraft: picture(),
          hshooterBoss: picture(),
          hshooterEnemyAtlas: picture(384, 96),
        }
      : {}),
    ...(type === 'adventure'
      ? {
          adventurePlayerPoses: Object.fromEntries(
            ['front', 'back', 'side', 'front1', 'side1'].map((pose) => [pose, picture()]),
          ),
          adventureEnemyAtlas: picture(480, 96),
          adventureObjectAtlas: picture(672, 112),
        }
      : {}),
    cards: { show: (_cards: unknown, done?: () => void) => done?.(), active: false },
    sfx: { play: nothing },
    music: { playJingle: nothing, playSong: nothing, stopSong: nothing },
    particles: { burst: nothing, trail: nothing, emit: nothing, clear: nothing },
    camera: new Camera(),
    rng: new Rng(1),
    renderer: { juice: 1, button: (name: string) => name },
    shake: nothing,
    hitStop: nothing,
  } as unknown as EngineContext;
  const game = archetypes[type].create(engine, spec);
  game.start();
  return { game, spec };
}

/** The bot plays for `seconds`, or until `done`. Returns how long it took. */
function play(game: GameInstance, seconds: number, done: () => boolean = () => false): number {
  const snap = {} as InputSnapshot;
  for (const button of LOGICAL_BUTTONS)
    snap[button] = { held: false, pressed: false, released: false };
  for (let frame = 0; frame < seconds * 60; frame++) {
    if (done() || game.result) return frame / 60;
    const held = game.pilot?.() ?? {};
    for (const button of LOGICAL_BUTTONS) {
      const now = !!held[button];
      const { held: was } = snap[button];
      Object.assign(snap[button], { held: now, pressed: now && !was, released: !now && was });
    }
    game.update(1 / 60, snap);
  }
  return Infinity;
}

describe('the bots that play the attract mode', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: () => picture() });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('gets a platformer hero to the way out of the first level', () => {
    const { game } = start('platformer');
    const at = game as unknown as { levelIndex: number };
    expect(play(game, 40, () => at.levelIndex > 0)).toBeLessThan(40);
  });

  it('fights and finds its way through an adventure', () => {
    const { game } = start('adventure');
    const rooms = new Set<number>();
    const at = game as unknown as { roomIx: number };
    play(game, 45, () => {
      rooms.add(at.roomIx);
      return false;
    });
    expect(rooms.size).toBeGreaterThanOrEqual(4);
    expect(game.hud.lives).toBeGreaterThan(0);
  });

  it.each(['shooter', 'hshooter'] as const)('flies a %s, shoots and does not die', (type) => {
    const { game } = start(type);
    const { lives } = game.hud;
    play(game, 40);
    expect(game.hud.lives).toBe(lives);
    expect(game.hud.score).toBeGreaterThan(800);
  });
});

describe('FlierPilot', () => {
  const view = (more: Partial<FlierView> = {}): FlierView => ({
    fires: 'up',
    x: 250,
    y: 260,
    w: 6,
    h: 6,
    speed: 170,
    drift: 0,
    bounds: { left: 10, top: 100, right: 500, bottom: 280 },
    safe: false,
    threats: [],
    targets: [],
    loot: [],
    arm: 'charge',
    fast: true,
    bombs: 0,
    rolls: false,
    ...more,
  });
  const thing = (x: number, y: number, vx = 0, vy = 0, size = 8): FlierThing => ({
    x,
    y,
    vx,
    vy,
    w: size,
    h: size,
  });
  /** Which way it goes in the first half second. */
  const first = (seen: FlierView): HeldButtons => {
    const pilot = new FlierPilot();
    for (let frame = 0; frame < 30; frame++) {
      const held = pilot.think(seen);
      if (held.LEFT || held.RIGHT || held.UP || held.DOWN) return held;
    }
    return {};
  };

  it('gets out of the way of a shot', () => {
    const held = first(view({ threats: [thing(250, 200, 0, 110)], targets: [thing(250, 20)] }));
    expect(held.LEFT || held.RIGHT || held.UP || held.DOWN).toBe(true);
  });

  it('goes to where it can hit something, firing', () => {
    const held = first(view({ targets: [thing(400, 40, 0, 0, 20)] }));
    expect(held.RIGHT).toBe(true);
    expect(held.Y).toBe(true);
  });

  it('flies round rock that lies ahead', () => {
    // A wall ahead, open only at the top.
    const rock = (x: number, y: number) => x > 330 && x < 380 && y > 120;
    const held = first(
      view({
        fires: 'right',
        x: 250,
        y: 200,
        drift: 60,
        bounds: { left: 200, top: 30, right: 460, bottom: 280 },
        rock,
      }),
    );
    expect(held.UP).toBe(true);
  });
});
