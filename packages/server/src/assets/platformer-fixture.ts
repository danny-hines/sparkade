// Painted stand-ins for the three level fixtures that otherwise come from the
// curated pixel-art library: the exit gate, the checkpoint and the spring.
// platformer2's `spriteStyle: painted` paints all three on one sheet, in the
// same call shape as the gameplay prop sheet. A fixture that fails its checks
// keeps the library piece.

import sharp from 'sharp';
import {
  FighterPoseImageError,
  processGeneratedFighterPose,
  type MaskedSpriteImage,
  type ProcessedFighterPose,
} from './fighter-pose';
import { PAINTED_SPRITE_LOOK } from './sprite-style';

export const GENERATED_PLATFORMER_FIXTURES = ['exitGate', 'checkpoint', 'spring'] as const;

export type GeneratedPlatformerFixture = (typeof GENERATED_PLATFORMER_FIXTURES)[number];

export const PLATFORMER_FIXTURE_PROMPT_VERSION = 'platformer-fixture-v1';
export const PLATFORMER_FIXTURE_PIPELINE_PROMPT_VERSION = 'platformer-fixture-pipeline-v1';

/** One sheet, the three objects side by side. */
export const PLATFORMER_FIXTURE_BOARD = { width: 1536, height: 1024 } as const;

/** Stored size of each fixture: eight pixels to a world unit, like the painted
 * pickups. In tiles the gate is one and a half by two (painted gates are
 * arches, wider than the library door), the checkpoint one by one and a half,
 * the spring one by one. The game draws each a quarter larger again. */
export const PLATFORMER_FIXTURE_PX: Record<
  GeneratedPlatformerFixture,
  { width: number; height: number }
> = {
  exitGate: { width: 192, height: 256 },
  checkpoint: { width: 128, height: 192 },
  spring: { width: 128, height: 128 },
};

export interface PlatformerFixturePromptOptions {
  gameTitle: string;
  tagline: string;
  premise: string;
  colors: string;
}

export const FIXTURE_DIRECTION: Record<GeneratedPlatformerFixture, string> = {
  exitGate:
    'the way out of a level. Design one tall freestanding doorway, portal, archway or gate native to this world, about twice as tall as it is wide, seen straight from the front, standing on its own flat base. Its centre is open or softly glowing so it reads at a glance as the exit.',
  checkpoint:
    'a checkpoint marker. Design one slim freestanding beacon, banner, lantern post, totem or signal native to this world, clearly taller than it is wide, standing on its own flat base. It must read as a safe resting point, never as an enemy, a pickup or a hazard.',
  spring:
    'a bounce pad that throws the hero upward. Design one squat springboard, coiled spring, bouncy cap, drum or equivalent native to this world, wider than it is tall, seen from the side at rest on its own flat base, with a top that plainly looks springy.',
};

function clean(value: string, max = 500): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

export function buildPlatformerFixtureBoardPrompt(options: PlatformerFixturePromptOptions): string {
  return [
    'PLATFORMER FIXTURE BOARD: exactly THREE separate objects standing side by side in one row, read left to right, with a wide gap of flat green between neighbours and around the whole row.',
    `Game: ${clean(options.gameTitle, 80)} — ${clean(options.tagline, 120)}. Premise: ${clean(options.premise, 240)}.`,
    'Use the attached key art as visual direction for world, materials, shapes, era, mood and rendering style.',
    'Each object is complete, isolated and one solid piece with nothing floating beside it. No object touches another or the edge of the picture.',
    ...GENERATED_PLATFORMER_FIXTURES.map(
      (role, index) => `Object ${index + 1}, asset role ${role}: ${FIXTURE_DIRECTION[role]}`,
    ),
    'All three are built from the same materials so they belong to one world, yet each has its own silhouette.',
    'Do not draw labels, text, numbers, grid lines, borders, cast shadows, scenery, ground, people, creatures or extra objects.',
    `Color direction: ${clean(options.colors)}. Make each silhouette distinct, bold and readable when shown small in the game.`,
    PAINTED_SPRITE_LOOK,
    'The entire background, the gaps and every enclosed opening must be perfectly flat #00ff00. Never use neon green inside an object.',
  ].join(' ');
}

/** Key and normalize one painted fixture onto its fixed canvas. */
export async function processGeneratedPlatformerFixture(
  image: Buffer | MaskedSpriteImage,
  role: GeneratedPlatformerFixture,
): Promise<ProcessedFighterPose> {
  const { width, height } = PLATFORMER_FIXTURE_PX[role];
  const processed = await processGeneratedFighterPose(image, {
    width,
    height,
    padding: 4,
    bottomPadding: 0,
    removeGreenSpill: true,
    colors: 32,
    smooth: true,
    minSubjectFraction: 0.004,
    maxSubjectFraction: 0.86,
    minSubjectSpanFraction: 0.04,
  });
  const bounds = processed.metrics.outputBounds;
  // A fixture has to fill a fair part of its footprint to be found in play.
  if (bounds.width < width * 0.3 || bounds.height < height * 0.3) {
    throw new FighterPoseImageError(
      'inconsistent-scale',
      `generated ${role} fixture is too small (${bounds.width}x${bounds.height})`,
    );
  }
  return processed;
}

/** A run of sheet columns that holds one object. */
export interface FixtureBand {
  left: number;
  width: number;
}

/**
 * Find the objects on a sheet by their columns: `occupied[x]` says whether
 * column `x` holds anything but background. Runs closer than `joinGap`
 * columns are one object (a banner beside its pole); runs narrower than
 * `minWidth` are specks. Left to right.
 */
export function fixtureBands(
  occupied: readonly boolean[],
  joinGap: number,
  minWidth: number,
): FixtureBand[] {
  const bands: FixtureBand[] = [];
  let start = -1;
  for (let x = 0; x <= occupied.length; x++) {
    const on = x < occupied.length && occupied[x]!;
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      const last = bands[bands.length - 1];
      if (last && start - (last.left + last.width) < joinGap) last.width = x - last.left;
      else bands.push({ left: start, width: x - start });
      start = -1;
    }
  }
  return bands.filter((band) => band.width >= minWidth);
}

/**
 * Cut the sheet into its three objects and check each on its own. The painter
 * gives each object the room it needs rather than an equal third, so the
 * objects are found by the green gaps between them, not by fixed cells.
 */
export async function processGeneratedPlatformerFixtureBoard(
  image: Buffer,
): Promise<Array<{ role: GeneratedPlatformerFixture; png?: Buffer; error?: string }>> {
  const { width, height } = PLATFORMER_FIXTURE_BOARD;
  const board = await sharp(image).resize(width, height, { fit: 'fill' }).png().toBuffer();
  const { data, info } = await sharp(board)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  // A column is occupied when more than a sliver of it is not the green key.
  const occupied = Array.from({ length: width }, (_, x) => {
    let count = 0;
    for (let y = 0; y < height; y++) {
      const at = (y * width + x) * info.channels;
      const r = data[at]!;
      const g = data[at + 1]!;
      const b = data[at + 2]!;
      if (!(g > 140 && g > r * 1.35 && g > b * 1.35)) count++;
    }
    return count > height * 0.004;
  });
  const bands = fixtureBands(occupied, Math.round(width * 0.012), Math.round(width * 0.03));
  const failAll = (error: string) => GENERATED_PLATFORMER_FIXTURES.map((role) => ({ role, error }));
  if (bands.length !== GENERATED_PLATFORMER_FIXTURES.length)
    return failAll(`Expected three objects on the sheet, found ${bands.length}`);
  if (bands[0]!.left === 0 || bands[2]!.left + bands[2]!.width === width)
    return failAll('An object runs off the sheet');
  return Promise.all(
    GENERATED_PLATFORMER_FIXTURES.map(async (role, index) => {
      try {
        const band = bands[index]!;
        // Each crop takes half of the green gap on either side.
        const before = index === 0 ? 0 : bands[index - 1]!.left + bands[index - 1]!.width;
        const after = index === bands.length - 1 ? width : bands[index + 1]!.left;
        const left = Math.floor((before + band.left) / 2);
        const right = Math.ceil((band.left + band.width + after) / 2);
        const crop = await sharp(board)
          .extract({ left, top: 0, width: right - left, height })
          .png()
          .toBuffer();
        const processed = await processGeneratedPlatformerFixture(crop, role);
        const bounds = processed.metrics.sourceBounds;
        if (bounds.top < 2 || bounds.top + bounds.height > height - 2)
          throw new Error('Fixture runs off the sheet');
        return { role, png: processed.png };
      } catch (error) {
        return { role, error: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
}
