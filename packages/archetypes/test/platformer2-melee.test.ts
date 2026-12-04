import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlatformerHeroState } from '../src/platformer/game';
import {
  MELEE_HIT_FROM,
  MELEE_HIT_UNTIL,
  MELEE_S,
  RUN_FROM_ATTACK_PHASE,
  attackFrame,
  pickHeroAnimation,
  runsFromAttack,
} from '../src/platformer2/animation';
import type { HeroManifest } from '../src/platformer2/manifest';
import { createSheetHeroRenderer } from '../src/platformer2/renderer';

const DT = 1 / 60;
const anim = (row: number, frames: number, frameMs = 100, loop = true) => ({
  row,
  frames,
  frameMs,
  loop,
});
const ATTACK = anim(3, 5, 100, false);
const MANIFEST: HeroManifest = {
  version: 1,
  id: 'test',
  frame: { width: 40, height: 50, anchorX: 20, baseline: 49 },
  standingHeight: 30,
  scales: [1, 2],
  animations: {
    idle: anim(0, 1, 1000),
    run: anim(1, 8, 83),
    jump: anim(2, 6, 150, false),
    attack: ATTACK,
    shoot: anim(4, 1, 1000),
    'run-shoot': anim(5, 8, 83),
    'jump-shoot': anim(6, 6, 83, false),
  },
};
const sheet = { width: 320, height: 350 } as unknown as CanvasImageSource;
const hero = (patch: Partial<PlatformerHeroState>): PlatformerHeroState => ({
  feetX: 106,
  feetY: 194,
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

/** meleeT as the game counts it: set to MELEE_S on the press, then less a
 * fixed step each step until it reaches 0 (game.ts updatePlayer). */
function attackTimes(): number[] {
  const times: number[] = [];
  for (let t = MELEE_S; t > 0; t = Math.max(0, t - DT)) times.push(t);
  return times;
}
/** The game's own test for "the attack can hit" (game.ts `meleeActive`). */
const canHit = (t: number) => t <= MELEE_HIT_FROM && t > MELEE_HIT_UNTIL;

describe('platformer2 melee attack frames', () => {
  it('mirrors the shared game attack timing', () => {
    const game = readFileSync(new URL('../src/platformer/game.ts', import.meta.url), 'utf8');
    expect(game).toContain(`this.meleeT = ${MELEE_S};`);
    expect(game).toContain(`this.meleeT <= ${MELEE_HIT_FROM} && this.meleeT > ${MELEE_HIT_UNTIL}`);
  });

  it('plays the five frames in order, with the strike over the whole hit window', () => {
    const times = attackTimes();
    const frames = times.map((t) => attackFrame(t, ATTACK));
    expect(frames).toHaveLength(29);
    // Wind-up two steps a frame, then the strike through the hit window and
    // held to the end of the attack.
    expect(frames).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
    ]);
    const firstStrike = frames.indexOf(4);
    expect(frames.slice(0, firstStrike + 1)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4]);
    const hitSteps = times.filter(canHit);
    expect(hitSteps).toHaveLength(9);
    for (const t of hitSteps) expect(attackFrame(t, ATTACK)).toBe(4);
    // Every wind-up frame is over before the attack can hit.
    expect(canHit(times[firstStrike]!)).toBe(true);
    expect(canHit(times[firstStrike - 1]!)).toBe(false);
  });

  it('never plays backwards: no frame goes before the one shown the step before', () => {
    for (const frames of [5, 3, 2]) {
      const shown = attackTimes().map((t) => attackFrame(t, anim(3, frames, 100, false)));
      for (let i = 1; i < shown.length; i++) expect(shown[i]).toBeGreaterThanOrEqual(shown[i - 1]!);
      // From the first step that can hit to the last step of the attack: the strike.
      const times = attackTimes();
      const from = times.findIndex(canHit);
      expect(shown.slice(from)).toEqual(times.slice(from).map(() => frames - 1));
    }
  });

  it('an air attack that lands before it ends holds the strike on the ground, then hands off', () => {
    const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    const times = attackTimes();
    // Lands six steps before the end, as the melee script's air attack does,
    // and skids to a stop while the attack runs out.
    const landAt = times.length - 6;
    times.forEach((t, i) => {
      const patch =
        i < landAt
          ? { onGround: false, vy: 120, vx: 91, groundBelow: Infinity }
          : { vx: Math.max(0, 91 - 28 * (i - landAt)) };
      renderer.step(hero({ meleeT: t, ...patch }), DT);
      expect(renderer.current).toEqual({ animation: 'attack', frame: attackFrame(t, ATTACK) });
      if (i >= landAt) expect(renderer.current.frame).toBe(4);
    });
    renderer.step(hero({ moving: true, vx: 23 }), DT);
    // The run picks up from the strike's wide planted stance.
    expect(renderer.current).toEqual({ animation: 'run', frame: 3 });
  });

  it('spreads other frame counts the same way', () => {
    const three = anim(3, 3, 100, false);
    const frames = attackTimes().map((t) => attackFrame(t, three));
    expect(frames.slice(0, frames.indexOf(2) + 1)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2]);
    for (const t of attackTimes().filter(canHit)) expect(attackFrame(t, three)).toBe(2);
    expect(attackTimes().map((t) => attackFrame(t, anim(3, 1, 100, false)))).toEqual(
      attackTimes().map(() => 0),
    );
  });

  it('the renderer takes the frame from meleeT, on the ground and in the air', () => {
    for (const air of [false, true]) {
      const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
      // Idle a while first: a free-running clock would be well past frame 0.
      for (let i = 0; i < 40; i++) renderer.step(hero({}), DT);
      for (const t of attackTimes()) {
        const patch = air ? { onGround: false, vy: 120, groundBelow: Infinity } : {};
        renderer.step(hero({ meleeT: t, ...patch }), DT);
        expect(renderer.current).toEqual({ animation: 'attack', frame: attackFrame(t, ATTACK) });
      }
    }
  });

  it('goes straight to idle, run or the jump arc when the attack ends', () => {
    const attack = (renderer: ReturnType<typeof createSheetHeroRenderer>) => {
      for (const t of attackTimes()) renderer.step(hero({ meleeT: t }), DT);
    };
    const idle = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    attack(idle);
    idle.step(hero({}), DT);
    expect(idle.current).toEqual({ animation: 'idle', frame: 0 });

    const run = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    attack(run);
    run.step(hero({ moving: true, vx: 20 }), DT);
    expect(run.current).toEqual({ animation: 'run', frame: 3 });

    const air = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    const falling = { onGround: false, vy: 200, gravity: 860, groundBelow: Infinity };
    for (const t of attackTimes()) air.step(hero({ meleeT: t, ...falling }), DT);
    air.step(hero(falling), DT);
    // Falling, never went up this time in the air: the jump's fall pose.
    expect(air.current).toEqual({ animation: 'jump', frame: 3 });
  });

  it('runs on the step a ground attack ends with a direction held, never idle in between', () => {
    expect(RUN_FROM_ATTACK_PHASE).toBe(0.375);
    // As the game reports it: held still until the attack ends, no speed yet
    // on the step it does, the held direction applied from the next.
    const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    const shown: string[] = [];
    const show = () => shown.push(`${renderer.current.animation}:${renderer.current.frame}`);
    for (const t of attackTimes()) {
      renderer.step(hero({ meleeT: t, heldDirection: 1 }), DT);
      show();
    }
    renderer.step(hero({ heldDirection: 1 }), DT);
    show();
    for (const vx of [23, 46, 69, 91]) {
      renderer.step(hero({ heldDirection: 1, moving: true, vx }), DT);
      show();
    }
    expect(shown).not.toContain('idle:0');
    const end = attackTimes().length;
    // The strike, then the run from its wide stance on the very next step,
    // going on forwards from there as the hero picks up speed.
    expect(shown.slice(end - 1, end + 2)).toEqual(['attack:4', 'run:3', 'run:3']);
    const runFrames = shown.slice(end).map((s) => Number(s.split(':')[1]));
    for (let i = 1; i < runFrames.length; i++)
      expect(runFrames[i]).toBeGreaterThanOrEqual(runFrames[i - 1]!);
  });

  it('stays idle after an attack with nothing held, and runs at most one step into a wall', () => {
    const still = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    for (const t of attackTimes()) still.step(hero({ meleeT: t, heldDirection: 0 }), DT);
    still.step(hero({ heldDirection: 0 }), DT);
    expect(still.current).toEqual({ animation: 'idle', frame: 0 });

    // Pushing into a wall: the game never gives the hero speed.
    const wall = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    for (const t of attackTimes()) wall.step(hero({ meleeT: t, heldDirection: 1 }), DT);
    wall.step(hero({ heldDirection: 1 }), DT);
    expect(wall.current.animation).toBe('run');
    for (let i = 0; i < 20; i++) {
      wall.step(hero({ heldDirection: 1 }), DT);
      expect(wall.current).toEqual({ animation: 'idle', frame: 0 });
    }

    // Held with no speed anywhere else (not straight after an attack): idle.
    expect(runsFromAttack('idle', { onGround: true, meleeT: 0, heldDirection: 1 })).toBe(false);
    expect(runsFromAttack('run', { onGround: true, meleeT: 0, heldDirection: 1 })).toBe(false);
    expect(runsFromAttack('attack', { onGround: false, meleeT: 0, heldDirection: 1 })).toBe(false);
    expect(runsFromAttack('attack', { onGround: true, meleeT: 0 })).toBe(false);
    expect(runsFromAttack('attack', { onGround: true, meleeT: 0, heldDirection: -1 })).toBe(true);
    const ground = { onGround: true, moving: false, meleeT: 0, shotPoseT: 0, charge: 0 };
    expect(pickHeroAnimation({ ...ground, pushing: true })).toBe('run');
    expect(pickHeroAnimation({ ...ground, pushing: true, landing: true })).toBe('jump');
    expect(pickHeroAnimation({ ...ground, pushing: true, shotPoseT: 0.1 })).toBe('shoot');
  });

  it('turns with the run when the attack ends with the other direction held', () => {
    const calls: string[] = [];
    const ctx = {
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      translate: () => calls.push('translate'),
      scale: (x: number) => calls.push(`scale ${x}`),
      drawImage: () => calls.push('draw'),
    } as unknown as CanvasRenderingContext2D;
    const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    for (const t of attackTimes()) renderer.step(hero({ meleeT: t, heldDirection: -1 }), DT);
    // The game still reports the attack's facing on this step.
    const ended = hero({ heldDirection: -1, facing: 1 });
    renderer.step(ended, DT);
    expect(renderer.current).toEqual({ animation: 'run', frame: 3 });
    renderer.draw(ctx, ended, 0, 0);
    expect(calls).toContain('scale -1');
    // From the next step the game's own facing is used again.
    calls.length = 0;
    const turned = hero({ heldDirection: -1, facing: -1, moving: true, vx: -23 });
    renderer.step(turned, DT);
    renderer.draw(ctx, turned, 0, 0);
    expect(calls).toContain('scale -1');
    calls.length = 0;
    const back = hero({ heldDirection: 1, facing: 1, moving: true, vx: 23 });
    renderer.step(back, DT);
    renderer.draw(ctx, back, 0, 0);
    expect(calls).toEqual(['draw']);
  });
});
