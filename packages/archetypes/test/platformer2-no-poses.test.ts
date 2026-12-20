// A stored platformer2 game carries only its hero sheet, no generated player
// pose set: the shared platformer must start and play with a sheet hero and
// no poses, while today's platformer (no hero renderer) still requires them.
import { describe, expect, it, vi } from 'vitest';
import type { EngineContext, GameInstance } from '@sparkade/engine';
import type { PlatformerSpec } from '@sparkade/shared';
import { createPlatformerGame } from '../src/platformer/game';
import { platformerStyleExample } from '../src/platformer/examples';
import { BUILTIN_HERO_MANIFEST } from '../src/platformer2/builtin-hero.generated';
import { createPlatformer2Game } from '../src/platformer2/index';
import { goldenPlatformerSpec, input, stubEngine } from './platformer2-fixtures';

vi.mock('@sparkade/engine', async (original) => ({
  ...(await original<typeof import('@sparkade/engine')>()),
  createSilhouetteAura: () => ({ rings: [] }),
  makeBackdrop: () => ({}),
}));

const DT = 1 / 60;
const SHEET = { width: 4096, height: 4096 } as unknown as CanvasImageSource;
const noPoses = (spec: PlatformerSpec): EngineContext => ({
  ...stubEngine(spec),
  platformerPoses: null,
  platformerRunInbetweens: null,
});

type Game = GameInstance & { px: number; projs?: unknown[] };

describe('a platformer2 game without a generated pose set', () => {
  it.each(['acrobat', 'runAndGun', 'meleeAction', 'armedClimber', 'towerClimber'] as const)(
    'starts and plays (%s): run, jump, attack and shoot read no missing pose',
    (style) => {
      const spec = platformerStyleExample(goldenPlatformerSpec(), style);
      const game = createPlatformer2Game(noPoses(spec), spec, {
        manifest: BUILTIN_HERO_MANIFEST,
        sheet: SHEET,
        scale: 1,
      }) as Game;
      game.start();
      const startX = game.px;
      const routine: Parameters<typeof input>[0][] = [
        ...Array(40).fill(['RIGHT']),
        ...Array(20).fill(['RIGHT', 'A']),
        ...Array(20).fill(['RIGHT', 'Y']),
        ...Array(20).fill(['Y']),
        ...Array(20).fill(['UP', 'Y']),
        ...Array(30).fill([]),
      ];
      for (const held of routine) game.update(DT, input(held));
      expect(game.px).not.toBe(startX);
    },
  );
});

describe('today’s platformer without a generated pose set', () => {
  it('still refuses to start, with the same message', () => {
    const spec = goldenPlatformerSpec();
    expect(() => createPlatformerGame(noPoses(spec), spec)).toThrow(
      'Platformer games require a complete generated player pose set',
    );
  });
});
