// Shooter V2 lab: the story cards, painted from the finished ship and flagship
// so the cards show the craft that are really flown. Two steps:
//
//   npx tsx scripts/shooter2-card-jobs.mts <world.json> <out dir>
//     writes jobs-cards.json for shooter2-lab.mts, two tries a card
//   npx tsx scripts/shooter2-card-jobs.mts --pack <game dir> intro=<png> boss=<png> ...
//     stores the chosen ones as card-<name>.webp, at the size a card is drawn
//
// world.json `cards`: the two pictures and a description of each, the world, the
// pilot (seen from behind: a player's likeness is never sent) and the scenes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import type { PaintJob } from './shooter2-paint.mts';

const TRIES = 2;
/** A card's picture on the screen: 420 by 180 units, two pixels each. */
const CARD = { width: 840, height: 360 };

interface Cards {
  ship: string;
  shipLook: string;
  flagship: string;
  flagshipLook: string;
  world: string;
  pilot: string;
  scenes: Record<string, string>;
}

const STYLE =
  'Style: the finished painted look of the attached picture, with bold dark outlines, rich colour and clear shapes, on a fully painted background. Not pixel art, not a photograph. One single wide picture that fills the frame from edge to edge. The attached pictures are design references only: do not copy their flat green background, their layout or their straight-from-above view. No words, letters, numbers, logos, frames, panels or user interface.';

function cardPrompt(cards: Cards, name: string): string {
  const boss = name === 'boss';
  // The words and the portrait lie over the upper left of a card.
  const place = boss
    ? 'the flagship stays in the right half, the ship in the lower middle, and the upper left quarter is calm dark sky, because words go there.'
    : 'the ship sits in the lower right two thirds of this wide low picture, whole, with no part cut off; the upper left quarter is calm sky with little in it, because words go there.';
  const pilot = cards.pilot[0]!.toUpperCase() + cards.pilot.slice(1);
  return [
    `Paint a wide story illustration for an arcade flying game. The world: ${cards.world}`,
    `The scene: ${cards.scenes[name]!.replaceAll('{pilot}', pilot)}`,
    `THE SHIP (attached picture, seen there from straight above, nose up) is the most important thing in this picture and must be recognisably that exact machine: ${cards.shipLook}`,
    ...(boss
      ? [
          `THE FLAGSHIP (second attached picture, seen there from straight above with its prow down) must be recognisably that exact machine: ${cards.flagshipLook}`,
        ]
      : []),
    `Composition: ${place}`,
    STYLE,
  ].join('\n\n');
}

const args = process.argv.slice(2);
if (args[0] === '--pack') {
  const [, dir, ...picks] = args;
  if (!dir || !picks.length) throw new Error('Usage: --pack <game dir> <card>=<png> ...');
  for (const pick of picks) {
    const [name, path] = pick.split('=') as [string, string];
    const image = sharp(resolve(path)).resize(CARD.width, CARD.height, { fit: 'cover' });
    const { size } = await image
      .webp({ quality: 88 })
      .toFile(join(resolve(dir), `card-${name}.webp`));
    console.log(`${name}: ${Math.round(size / 1000)} kB`);
  }
} else {
  const [worldPath, out] = args;
  if (!worldPath || !out) throw new Error('Usage: <world.json> <out dir>');
  const world = JSON.parse(readFileSync(resolve(worldPath), 'utf8')) as {
    budget: { tag: string; limitUsd: number };
    cards: Cards;
  };
  const jobs = Object.keys(world.cards.scenes).flatMap((name) =>
    Array.from({ length: TRIES }, (_, n): PaintJob => ({
      name: `card-${name}-${n + 1}`,
      model: 'meta:muse-image-2.0',
      image: world.cards.ship,
      ...(name === 'boss' ? { references: [world.cards.flagship] } : {}),
      width: 1792,
      height: 768,
      prompt: cardPrompt(world.cards, name),
    })),
  );
  mkdirSync(resolve(out), { recursive: true });
  const { tag, limitUsd } = world.budget;
  const plan = { budget: tag, limitUsd, out: join(out, 'cards'), jobs };
  writeFileSync(join(resolve(out), 'jobs-cards.json'), JSON.stringify(plan, null, 1));
  console.log(`${jobs.length} jobs`);
}
