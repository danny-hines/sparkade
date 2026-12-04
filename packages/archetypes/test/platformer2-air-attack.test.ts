// A melee attack on a body with only idle, run and jump: in the air the jump
// arc goes on (not the upright idle floating mid-air); on the ground the
// attack's stand-in, idle, shows as before.
import { describe, expect, it } from 'vitest';
import type { PlatformerHeroState } from '../src/platformer/game';
import { airAttackStandIn } from '../src/platformer2/animation';
import type { HeroManifest } from '../src/platformer2/manifest';
import { createSheetHeroRenderer } from '../src/platformer2/renderer';
import { anim, heroState } from './platformer2-fixtures';

const DT = 1 / 60;
const BASE = {
  version: 1 as const,
  frame: { width: 40, height: 50, anchorX: 20, baseline: 49 },
  standingHeight: 30,
  scales: [1],
  runCycle: 80,
};
const THREE: HeroManifest = {
  ...BASE,
  id: 'three',
  animations: { idle: anim(0, 1, 1000), run: anim(1, 8, 83), jump: anim(2, 6, 150, false) },
};
const WITH_ATTACK: HeroManifest = {
  ...BASE,
  id: 'attack',
  animations: { ...THREE.animations, attack: anim(3, 5, 100, false) },
};
const sheet = { width: 320, height: 200 } as unknown as CanvasImageSource;

/** Up from the ground, then an attack pressed in the air (game timing). */
function airAttack(manifest: HeroManifest): string[] {
  const hero = createSheetHeroRenderer({ manifest, sheet, scale: 1 });
  const shown: string[] = [];
  const step = (patch: Partial<PlatformerHeroState>) => {
    hero.step(heroState(patch), DT);
    shown.push(hero.current.animation);
  };
  step({});
  let feetY = 200;
  let vy = -300;
  for (let i = 0; i < 6; i++) {
    feetY += vy * DT;
    vy += 860 * DT;
    step({ onGround: false, feetY, vy });
  }
  for (let meleeT = 0.48; meleeT > 0; meleeT -= DT) {
    feetY += vy * DT;
    vy += 860 * DT;
    step({ onGround: false, feetY, vy, meleeT });
  }
  return shown;
}

describe('platformer2 attack on a body without the attack animation', () => {
  it('keeps the jump arc for an attack in the air', () => {
    const shown = airAttack(THREE);
    expect(shown[0]).toBe('idle');
    expect(shown.slice(1).every((name) => name === 'jump')).toBe(true);
  });

  it('shows the attack in the air when the body has one', () => {
    const shown = airAttack(WITH_ATTACK);
    expect(shown.slice(7).every((name) => name === 'attack')).toBe(true);
  });

  it('keeps the idle stand-in for an attack on the ground', () => {
    const hero = createSheetHeroRenderer({ manifest: THREE, sheet, scale: 1 });
    hero.step(heroState({ meleeT: 0.48 }), DT);
    expect(hero.current.animation).toBe('idle');
  });

  it('only replaces a missing attack in the air', () => {
    expect(airAttackStandIn('attack', false, true)).toBe('jump');
    expect(airAttackStandIn('attack', false, false)).toBe('attack');
    expect(airAttackStandIn('attack', true, true)).toBe('attack');
    expect(airAttackStandIn('shoot', false, true)).toBe('shoot');
  });
});
