#!/usr/bin/env tsx
// Paints the test dungeon's own art (packages/web/src/test-dungeon/art): the
// workshop's robot, its scrap robots, what stands about, the cloth over the
// guardian, and the floor of the four rooms with their blueprint. The dungeon is
// a built-in room, so this is run by hand when its art or its rooms change, never
// by a kiosk or a job.
//
//   npx tsx scripts/test-dungeon-art.mts paint robot|scrap|gear|cloth|floor|blueprint ...
//   npx tsx scripts/test-dungeon-art.mts pack
//
// `paint` goes through the same painter, prompts and checks as a game's own art
// (packages/server/src/pipeline/adventure2-paint.ts), with the workshop for a
// world; every painting is a Muse Image 2.0 call (1 cent), recorded in the V2
// spend ledger. What passes is kept in data/experiments/test-dungeon-art, three
// tries of a floor side by side: name the one to ship in CHOSEN. `pack` writes the
// files the shell ships, at the size they are drawn at. No calls.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'prettier';
import sharp from 'sharp';
import {
  DISPLAY_SCALE,
  type Adventure2Figure,
  type Adventure2Prop,
  type Adventure2Sheet,
} from '../packages/shared/src/index';
import { TEST_DUNGEON_ROWS, testDungeonRooms } from '../packages/archetypes/src/test-dungeon/rooms';
import {
  boardOf,
  boardSize,
  boardTemplate,
  type BoardName,
} from '../packages/server/src/assets/adventure2-boards';
import {
  FIGURE_SHEETS,
  checkedSheet,
  joinRows,
} from '../packages/server/src/assets/adventure2-figures';
import {
  GROUND_SIZE,
  groundPlan,
  planPicture,
} from '../packages/server/src/assets/adventure2-grounds';
import { PROPS_SHEET, cutProps } from '../packages/server/src/assets/adventure2-props';
import { straightGround } from '../packages/server/src/assets/adventure2-straighten';
import { cutFromGreen } from '../packages/server/src/assets/shooter2-raster';
import { paintMoves } from '../packages/server/src/pipeline/adventure2-paint';
import {
  creatureSheetPrompt,
  groundPrompt,
  heroSheetPrompt,
  propsPrompt,
} from '../packages/server/src/pipeline/adventure2-prompts';
import type { Adventure2WorldLook } from '../packages/server/src/pipeline/adventure2-world';
import { roomArtKit, root } from './room-art-kit.mts';

const { outDir, paint } = roomArtKit({
  folder: 'test-dungeon-art',
  what: 'test dungeon art',
  // Danny said "Build it", within the ten dollars for adventure V2.
  budget: 'adventure-v2-10',
  limitUsd: 10,
});
const kept = (name: string) => join(outDir, name);

// -------------------------------------------------- the workshop, as a world

const same = <T,>(here: T, there = here) => ({ here, there });
const WORKSHOP: Adventure2WorldLook = {
  idea: 'hook',
  seed: 7,
  names: same('The workshop', 'The blueprint'),
  glow: same('#ffb347', '#8fd4ff'),
  law: 'calm',
  temper: 'guards',
  weapon: {
    kind: 'hammer',
    look: 'A stout workshop mallet: a square head of brushed steel with orange bands, on a short dark grey handle',
  },
  hero: 'A slim friendly humanoid ROBOT, the workshop helper: a smooth round cream-white helmet for a head, whose whole front is a dark glass visor with two small glowing cyan eyes; cream-white enamel plates on chest, thighs and upper arms; bright orange shoulder caps, forearms, hands, knees and boots; dark charcoal rubber joints between the plates; a small orange disc on each side of the helmet. No clothes, no hair, no skin',
  foes: same(
    'Squat hunched SCRAP ROBOTS built from workshop leftovers: a round kettle-like head of dented copper with two small round red lamp eyes, a barrel trunk of scratched teal enamel, thick arms and big closed fists of dull grey iron, short legs and feet of teal enamel with copper knee caps',
  ),
  tool: {
    name: 'Magnet hook',
    look: 'A small three-pronged grappling claw of polished steel with an orange collar and an eye at its lower end',
  },
  shard: {
    name: 'Golden cog',
    look: 'A single thick golden cog wheel with eight teeth and a round hole, polished brass gold',
  },
  pool: 'A low round brass ring lying flat in the floor, filled with softly glowing blue drafting ink',
  stone:
    'A square wooden workshop crate with brass corner plates and an orange star painted on its flat top',
  shield:
    'a tall shield cut from a navy blue iron door plate, with a brass rim, brass rivets and one round brass porthole boss',
  post: 'One stout upright brass bollard on a navy iron foot, chest-high, with an orange band and a round brass knob on top that a hook can catch',
  ring: 'A large bright brass ring hanging on a small square navy iron plate, seen squarely from the front',
  areas: {
    area1: {
      name: 'The workshop',
      line: '',
      edges: 'built',
      here: {
        is: "A toymaker's workshop where games are built, seen from above",
        floor: 'Broad calm wooden planks in warm honey brown, worn smooth, even in tone',
        walls:
          'Navy blue painted iron plates with rows of small brass rivets and brass edges, here and there a copper pipe along the top',
        drop: 'Open shafts between the floors, sides of dark blue iron, sinking into near-black darkness',
        light: 'Warm evening lamp light',
        weather: 'none',
        colours: { floor: '#8a5a34', wall: '#1c2c52', drop: '#07090f' },
      },
      there: {
        is: 'The same workshop as it is on its own blueprint: a place drawn on blueprint paper, come alive',
        floor: 'Smooth blueprint paper in an even light sky blue, with only the faintest texture',
        walls:
          'Solid blocks in very dark ink navy, almost black-blue and far darker than the floor, whose edges and rivets are drawn in crisp thin white chalk lines',
        drop: 'Holes in the paper: near-black ink, with a thin chalk line along the upper edge',
        light: 'Cool even glow from the paper itself',
        weather: 'none',
        colours: { floor: '#5b93d8', wall: '#10183a', drop: '#04060c' },
      },
    },
  },
} as unknown as Adventure2WorldLook;

const CLOTH =
  'One tall broad statue in a workshop, completely hidden under a plain cream dust sheet that falls in soft folds to the floor, tied round the middle with one orange cord; two broad shoulders and a head can be guessed under the cloth. It stands facing the viewer; the camera looks down at it from a steep angle, about forty degrees, so its top shows a little. A polished hand-painted 2D game illustration: clean linework with a thin dark outline, smooth cel shading, sharp detail; not pixel art, no photorealism. It stands alone in the middle on flat pure green (#00ff00), with no floor, no shadow, no text.';

// ----------------------------------------------------------------- painting

interface Ask {
  role: string;
  prompt: string;
  width: number;
  height: number;
  image?: Buffer;
  references?: Buffer[];
}
const ask = async ({ role, image, references = [], ...request }: Ask): Promise<Buffer> => {
  const pictures = [...(image ? [image] : []), ...references];
  const png = await paint({ name: role, ...request, pictures });
  writeFileSync(kept(`painting-${role}-${Date.now()}.png`), png);
  return png;
};
/** As much of the generator's painting kit as a sheet of moves asks for. */
const kit = {
  world: WORKSHOP,
  version: 'test-dungeon',
  model: 'test-dungeon',
  paint: ask,
  cache: { getOrCompute: (_: string, make: () => Promise<unknown>) => make() },
  rethrow() {},
  note: (words: string) => console.log(words),
  refused: ({ role }: Ask, _: Buffer, why: string) => console.log(`${role} refused: ${why}`),
} as unknown as Parameters<typeof paintMoves>[0];

const keep = (name: string, webp: Buffer, about?: object) => {
  writeFileSync(kept(`${name}.webp`), webp);
  if (about) writeFileSync(kept(`${name}.json`), JSON.stringify(about));
  console.log(`kept ${name}`);
};

async function modelSheet(name: BoardName, prompt: string, references: Buffer[] = []) {
  const image = await boardTemplate(name, 'hammer');
  const png = await ask({ role: name, prompt, ...boardSize(boardOf(name)), image, references });
  return checkedSheet(name, png, 'hammer');
}

async function figures(
  names: readonly Adventure2Figure[],
  who: Parameters<typeof paintMoves>[3],
  sheet: Buffer,
): Promise<void> {
  await Promise.all(
    names.map(async (name) => {
      const rows = await Promise.all(
        FIGURE_SHEETS[name].boards.map((board) => paintMoves(kit, name, board, who, sheet)),
      );
      if (!rows.every((row) => !!row)) throw new Error(`${name} was not painted`);
      const made = await joinRows(name, rows as Buffer[]);
      keep(name, made.webp, made.sheet);
    }),
  );
}

async function floor(side: 'here' | 'there'): Promise<void> {
  const world = side === 'here' ? 0 : 1;
  const plan = groundPlan(testDungeonRooms('worlds'), world, 'built');
  const image = await planPicture(plan);
  const prompt = groundPrompt(WORKSHOP.areas.area1[side], false);
  for (const n of [1, 2, 3]) {
    const png = await ask({ role: `floor-${side}-${n}`, prompt, ...GROUND_SIZE, image });
    try {
      const { webp, cost } = await straightGround(png, plan, null, TEST_DUNGEON_ROWS);
      keep(`floor-${side}-${n}`, webp);
      console.log(`  its walls are ${cost.toFixed(2)} off the plan`);
    } catch (cause) {
      console.log(`floor-${side}-${n} refused: ${String(cause)}`);
    }
  }
}

const PAINT: Record<string, () => Promise<void>> = {
  async robot() {
    // The gym's robot, for its head, plates and colours.
    const like = await sharp(join(root, 'packages/web/src/gym/art/player.webp'))
      .extract({ left: 0, top: 0, width: 900, height: 560 })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
    const prompt = `${heroSheetPrompt(WORKSHOP.hero, WORKSHOP.weapon, false).replace('The attached picture', '@Image1')}\n\n@Image2 shows this very robot in other drawings, seen from the side: take its helmet, visor, plates, joints and colours from there, never its poses, its size or its camera.`;
    const sheet = await modelSheet('hero-sheet', prompt, [like]);
    const who = { role: 'hero', label: 'Robot', look: WORKSHOP.hero, armed: true };
    await figures(['heroWalk', 'heroAct', 'heroHook'], who, sheet);
  },
  async scrap() {
    const look = WORKSHOP.foes.here;
    const sheet = await modelSheet('foe-sheet', creatureSheetPrompt('foe', look));
    await figures(['foe1'], { role: 'scrap', label: 'Scrap robot', look }, sheet);
  },
  async gear() {
    const png = await ask({ role: 'gear', prompt: propsPrompt(WORKSHOP), ...PROPS_SHEET });
    const { webp, props } = await cutProps(png, 'hook');
    keep('props', webp, props);
  },
  async cloth() {
    const png = await ask({ role: 'cloth', prompt: CLOTH, width: 1536, height: 1024 });
    const { data, w, h } = await cutFromGreen(png);
    const raw = { width: w, height: h, channels: 4 } as const;
    keep('cloth', await sharp(data, { raw }).trim().webp({ quality: 92 }).toBuffer());
  },
  floor: () => floor('here'),
  blueprint: () => floor('there'),
};

// ------------------------------------------------------------------ packing

/** The floors that ship. */
const CHOSEN = { floor: 'floor-here-3', blueprint: 'floor-there-1' } as const;
/** What a figure's sheet is called in the shell. */
const SHEETS = {
  heroWalk: 'robot-walk',
  heroAct: 'robot-act',
  heroHook: 'robot-hook',
  foe1: 'scrap',
} as const satisfies Partial<Record<Adventure2Figure, string>>;
/** The cloth is drawn 66 units high. */
const CLOTH_PX = 66 * DISPLAY_SCALE;

async function pack(): Promise<void> {
  const artDir = join(root, 'packages/web/src/test-dungeon/art');
  const read = <T,>(name: string) => JSON.parse(readFileSync(kept(`${name}.json`), 'utf8')) as T;
  const sheets: Record<string, Adventure2Sheet> = {};
  for (const [name, file] of Object.entries(SHEETS)) {
    const sheet = read<Adventure2Sheet>(name);
    sheets[name] = sheet;
    await sharp(kept(`${name}.webp`))
      .resize(
        sheet.columns * sheet.cell[0] * DISPLAY_SCALE,
        sheet.rows * sheet.cell[1] * DISPLAY_SCALE,
        { fit: 'fill', kernel: 'lanczos3' },
      )
      .webp({ quality: 88, alphaQuality: 95, effort: 6 })
      .toFile(join(artDir, `${file}.webp`));
  }
  copyFileSync(kept('props.webp'), join(artDir, 'gear.webp'));
  await sharp(kept('cloth.webp'))
    .resize({ height: CLOTH_PX, kernel: 'lanczos3' })
    .webp({ quality: 90 })
    .toFile(join(artDir, 'cloth.webp'));
  for (const [name, file] of Object.entries(CHOSEN))
    await sharp(kept(`${file}.webp`))
      .webp({ quality: 88, effort: 6 })
      .toFile(join(artDir, `${name}.webp`));
  const about = { sheets, props: read<Partial<Record<Adventure2Prop, object>>>('props') };
  writeFileSync(
    join(artDir, 'art.json'),
    await format(JSON.stringify(about), { parser: 'json', printWidth: 100 }),
  );
}

const [command, ...names] = process.argv.slice(2);
if (command === 'pack') await pack();
else if (command === 'paint' && names.length && names.every((name) => PAINT[name]))
  for (const name of names) await PAINT[name]!();
else {
  console.log(existsSync(outDir) ? `Kept paintings are in ${outDir}` : 'Nothing is painted yet');
  console.log(`test-dungeon-art.mts paint ${Object.keys(PAINT).join('|')} ... | pack`);
}
