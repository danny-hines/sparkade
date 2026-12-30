// A painted platformer's small pictures bought by the sheet: what is asked for,
// cut and checked here, for the runner to choose from and store. A figure that
// comes out badly is only missing from what is returned; the runner paints that
// one alone. A sheet that could not be had at all throws.
import {
  buildPlatformerBossSheetPrompt,
  PLATFORMER_BOSS_SHEET,
  processGeneratedPlatformerBoss,
} from '../assets/platformer-boss';
import {
  buildPlatformerEnemySheetPrompt,
  GENERATED_PLATFORMER_ENEMIES,
  PLATFORMER_ENEMY_SHEET,
  processGeneratedPlatformerEnemy,
  type GeneratedPlatformerEnemy,
} from '../assets/platformer-enemy';
import {
  GENERATED_PLATFORMER_FIXTURES,
  processGeneratedPlatformerFixture,
  type GeneratedPlatformerFixture,
} from '../assets/platformer-fixture';
import {
  buildPlatformerItemSheetPrompt,
  platformerItemSheet,
  processGeneratedPlatformerProp,
  type GeneratedPlatformerProp,
  type PlatformerPropPromptOptions,
} from '../assets/platformer-prop';
import { cutSpriteSheet, sheetSize, type SpriteSheet } from '../assets/platformer-sheets';
import type { MaskedSpriteImage } from '../assets/fighter-pose';

/** How many sheets of the whole cast are painted: the best of each enemy is
 * kept. */
export const ENEMY_SHEETS = [1, 2] as const;
/** The boss's three stances, by the names its paintings go by in the review. */
export const BOSS_STANCES = ['B1', 'B2', 'B3'] as const;

export interface SheetPainter {
  paint(request: {
    role: string;
    label: string;
    prompt: string;
    reference: Buffer;
    size: string;
  }): Promise<Buffer>;
  /** Hears of a figure that could not be used, by the name of its painting. */
  refused(role: string): void;
}

type Sprites<Name extends string> = Partial<Record<Name, Buffer>>;

async function spritesOf<Name extends string>(
  painter: SheetPainter,
  sheet: SpriteSheet,
  names: readonly (Name | null)[],
  ask: { role: string; label: string; prompt: string; reference: Buffer },
  normalize: (name: Name, sprite: MaskedSpriteImage) => Promise<{ png: Buffer }>,
): Promise<Sprites<Name>> {
  const painting = await painter.paint({ ...ask, size: sheetSize(sheet) });
  const places = names.map((name, n) => name ?? (`empty ${n}` as const));
  const cells = await cutSpriteSheet(painting, sheet, places);
  const sprites: Sprites<Name> = {};
  await Promise.all(
    cells.map(async (cell, n) => {
      const name = names[n];
      if (!name) return;
      try {
        if ('error' in cell) throw new Error(cell.error);
        sprites[name] = (await normalize(name, cell.sprite)).png;
      } catch {
        painter.refused(`${ask.role}-${name}`);
      }
    }),
  );
  return sprites;
}

/** One sheet of the four enemies. */
export const paintEnemySheet = (
  painter: SheetPainter,
  keyArt: Buffer,
  options: Parameters<typeof buildPlatformerEnemySheetPrompt>[0],
): Promise<Sprites<GeneratedPlatformerEnemy>> =>
  spritesOf(
    painter,
    PLATFORMER_ENEMY_SHEET,
    GENERATED_PLATFORMER_ENEMIES,
    {
      role: `platformer-enemy-sheet-${options.version}`,
      label: `Enemy sheet ${options.version}`,
      prompt: buildPlatformerEnemySheetPrompt(options),
      reference: keyArt,
    },
    (role, sprite) => processGeneratedPlatformerEnemy(sprite, role, 'painted'),
  );

/** The boss in its three stances. */
export const paintBossSheet = (
  painter: SheetPainter,
  storyBoss: Buffer,
  options: Parameters<typeof buildPlatformerBossSheetPrompt>[0],
): Promise<Sprites<(typeof BOSS_STANCES)[number]>> =>
  spritesOf(
    painter,
    PLATFORMER_BOSS_SHEET,
    BOSS_STANCES,
    {
      role: 'platformer-boss-sheet',
      label: 'Boss sheet',
      prompt: buildPlatformerBossSheetPrompt(options),
      reference: storyBoss,
    },
    (_stance, sprite) => processGeneratedPlatformerBoss(sprite, 'painted'),
  );

const isFixture = (
  role: GeneratedPlatformerProp | GeneratedPlatformerFixture,
): role is GeneratedPlatformerFixture =>
  (GENERATED_PLATFORMER_FIXTURES as readonly string[]).includes(role);

/** Every prop of the game with its gate, checkpoint and spring. */
export function paintItemSheet(
  painter: SheetPainter,
  keyArt: Buffer,
  props: readonly PlatformerPropPromptOptions[],
): Promise<Sprites<GeneratedPlatformerProp | GeneratedPlatformerFixture>> {
  const sheet = platformerItemSheet(props.length);
  const empty = sheet.columns * (sheet.rows - 1) - props.length;
  return spritesOf<GeneratedPlatformerProp | GeneratedPlatformerFixture>(
    painter,
    sheet,
    [
      ...props.map(({ role }) => role),
      ...Array.from({ length: empty }, () => null),
      ...GENERATED_PLATFORMER_FIXTURES,
    ],
    {
      role: 'platformer-item-sheet',
      label: 'Gameplay item sheet',
      prompt: buildPlatformerItemSheetPrompt(props),
      reference: keyArt,
    },
    (role, sprite) =>
      isFixture(role)
        ? processGeneratedPlatformerFixture(sprite, role)
        : processGeneratedPlatformerProp(sprite, role, 'painted'),
  );
}
