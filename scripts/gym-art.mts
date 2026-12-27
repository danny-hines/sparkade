#!/usr/bin/env tsx
// Paints the gym's own art (packages/web/src/gym/art): the sparring gym, the
// robot the player fights as while their fighter is painted, the three robots
// it fights, and the scrap they burst into. The gym is a built-in room, so
// this is run by hand when its art changes, never by a kiosk or a job.
//
//   npx tsx scripts/gym-art.mts guides
//   npx tsx scripts/gym-art.mts paint --name <name> --prompt-file <txt>
//       --size <w>x<h> [--image <png>] [--ref <png> ...] [--tries <n>]
//   npx tsx scripts/gym-art.mts robot <who>[:<board>[:<note>]] ...
//   npx tsx scripts/gym-art.mts pack
//
// `guides` draws the flat colour plan the gym is painted over, from the room's
// own layout, and the mannequin boards of the robots. No calls. `paint` is ONE
// Muse Image 2.0 call (1 cent) a try. `robot` paints a robot over its boards
// with the same painter as the games' fighters: `boxer:sheet` its model sheet,
// `boxer` every board that is not there yet, `boxer:moves2:<what was wrong>`
// one board once more. Every call is recorded in the V2 spend ledger. `pack`
// cuts the chosen paintings out and writes the files the shell ships. No calls.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'prettier';
import sharp from 'sharp';
import { CHUTE, CHUTES, GATE, GYM_WALL, MONITOR } from '../packages/archetypes/src/gym/layout';
import { movesOf, type MoveMix } from '../packages/archetypes/src/fighter2/versions';
import {
  BOARD_SIZE,
  boardPicture,
  boardsFor,
  type FighterBoard,
} from '../packages/server/src/assets/fighter2-boards';
import {
  MODEL_SHEET_SIZE,
  SHEET_SIZE,
  cutBoard,
  faceFrom,
  missingFrames,
  packFighter,
} from '../packages/server/src/assets/fighter2-frames';
import { cutFromGreen, shapesOf } from '../packages/server/src/assets/shooter2-raster';
import { boardPrompt } from '../packages/server/src/pipeline/fighter2-prompts';
import { roomArtKit, root } from './room-art-kit.mts';

const command = process.argv[2];
const { outDir, paint, paintCommand } = roomArtKit({
  folder: 'gym-art',
  what: 'gym art',
  budget: 'fighter-v2-gym',
  // Danny said "Build the room" to about 60 cents and at most a dollar.
  limitUsd: 1,
});

// ---------------------------------------------------------------- the robots

const STYLE =
  'a polished hand-painted 2D game character illustration, like the hero of a modern hand-drawn game: clean confident linework with a thin dark outline around the whole figure, smooth cel shading with three or four tones per colour, small metal highlights, expressive readable silhouette, sharp fine detail at the full resolution of this picture. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look; no photorealism or 3D rendering';

interface Robot {
  mix: MoveMix;
  /** Frames it never shows are not painted. */
  needs(id: string): boolean;
  who: string;
  parts: string;
  /** A model sheet there is already. */
  sheet?: string;
}

/** A sparring robot never wins, never leaves the ground to strike, and bursts
 * where it would have fallen. */
const sparring = (id: string) => !/^(win|airKick|airPunch|fall[345])/.test(id);

const ROBOTS: Record<string, Robot> = {
  // The platformer lab's robot, from the same model sheet: the player's again.
  player: {
    mix: {
      body: 'lean',
      stance: 'kungfu',
      punchHigh: 'straight',
      kickHigh: 'side',
      punchLow: 'hook',
      kickLow: 'sweep',
      jump: 'tuck',
      win: 'fist',
    },
    needs: (id) => !id.startsWith('win'),
    who: 'the friendly slim test robot of a game-making workshop, a machine built like a person',
    parts:
      'smooth cream helmet-like head with a wide glossy black visor, two glowing cyan oval eyes and round orange ear caps; cream enamel plates on the chest, upper arms, thighs and shins; bold orange shoulders, forearms, knees and boots; dark charcoal joints, midriff and five-fingered hands; one round amber lamp in the middle of the chest.',
    sheet: join(root, 'data/experiments/loading-room-art/robot-a-1.png'),
  },
  boxer: {
    mix: {
      body: 'lean',
      stance: 'boxer',
      punchHigh: 'over',
      kickHigh: 'boot',
      punchLow: 'jab',
      kickLow: 'slide',
      jump: 'tuck',
      win: 'fist',
    },
    needs: sparring,
    who: 'a cheap, worn sparring robot that boxes, a machine built like a slim athletic person, a little battered and comical',
    parts:
      'a small head like an upturned steel bucket with rounded edges, one large round glowing amber lens for an eye in a dark ring, padded red leather boxing headgear strapped around the head, a bent little antenna on top; pale steel-grey plates on the chest, upper arms, thighs and shins with scratches, rivets and one strip of grey tape; bold red panels on the shoulders, knees and boots and red bands on the thighs; round padded red leather boxing gloves on both hands, only a little larger than a fist; dark charcoal segmented joints and midriff; a faded white practice target of two rings painted in the middle of the chest.',
  },
  dancer: {
    mix: {
      body: 'lean',
      stance: 'dance',
      punchHigh: 'backfist',
      kickHigh: 'heel',
      punchLow: 'palms',
      kickLow: 'spin',
      jump: 'crane',
      win: 'cheer',
    },
    needs: sparring,
    who: 'a cheap, worn sparring robot that fights like a dancer, a machine built like a slender agile person with long legs, a little battered and comical',
    parts:
      'a narrow egg-shaped brass head with two small round glowing pink eyes, a dark slotted mouth grille and a tall fan-shaped crest of three thin violet metal fins on top; warm brass plates on the chest, upper arms, thighs and shins with dents and rivets; bold violet panels on the shoulders, forearms, hips and lower legs with one cream stripe down each leg; slim dark charcoal hands and pointed violet boots; dark charcoal segmented joints and midriff; a faded white practice target of two rings painted in the middle of the chest.',
  },
  sumo: {
    mix: {
      body: 'heavy',
      stance: 'sumo',
      punchHigh: 'smash',
      kickHigh: 'charge',
      punchLow: 'jab',
      kickLow: 'sweep',
      jump: 'hop',
      win: 'flex',
    },
    needs: sparring,
    who: 'a cheap, worn sparring robot that wrestles like a sumo, a huge heavy machine built like a very big round person with thick arms and legs, a little battered and comical',
    parts:
      'a round copper boiler for a body with a big belly, a brass pressure gauge with a white dial in the middle of the belly and a ring of rivets around it; a small dome-shaped iron head sunk between the shoulders with two square glowing green-white eyes under a heavy brow and a short chimney pipe on top like a topknot; thick iron-grey arms and legs with bold teal-blue bands on the shoulders, forearms and shins; a thick belt with black and yellow slanting stripes around the hips; big dark iron hands and broad flat iron feet; dark charcoal joints.',
  },
};

const MACHINE =
  'It is a machine in every part: no skin, hair, cloth clothes, wounds or human face. Hands hold nothing.';

const sheetWords = ({ who, parts }: Robot) =>
  [
    'Create a CHARACTER MODEL SHEET (turnaround) for a 2D side-on fighting game: the same single ROBOT drawn three times, side by side in one row, full body from the top of the head to the soles of the feet, each figure the same height and standing on the same ground line, evenly spaced with a wide gap between them.',
    'LEFT: FRONT view, facing the viewer. MIDDLE: SIDE view in strict profile facing RIGHT (this is the view used in the game; draw it clearest). RIGHT: BACK view, seen from behind.',
    'All three in the same neutral standing pose: feet slightly apart, arms relaxed at the sides, hands empty.',
    `The robot is ${who}. It is built so that it can box, kick and duck: two arms with elbows and wrists, two legs with knees and sturdy feet, the head about one seventh of the height. Its parts, the same in all three views: ${parts} ${MACHINE}`,
    `Art style: ${STYLE}. @Image1 is another robot from the same workshop, only to show the way of painting: the same linework, shading and finish, but this robot looks quite different.`,
    'Background: perfectly flat solid #00ff00 green everywhere, no floor, shadow, scenery, frame, labels, text, letters, arrows or colour swatches. Do not use bright green in the robot.',
  ].join('\n\n');

/** The wording for a painted fighter speaks of a person. */
const boardWords = (robot: Robot, board: FighterBoard, wrong: readonly string[]) =>
  (
    [
      [
        'the same face, hair, head, skin tone, the same outfit pieces',
        'the same head, the same body parts',
      ],
      ["with the fighter's head", "with the robot's head"],
      ['with the fighter in their outfit', 'with the robot'],
      [
        'both arms are dressed alike and have the same skin tone, both legs are dressed alike',
        'both arms are alike, both legs are alike',
      ],
      ['Outfit: ', 'Its parts: '],
      ['the fighter of @Image2', 'the robot of @Image2'],
      ['MODEL SHEET of the fighter', 'MODEL SHEET of the robot'],
      ['the front of the outfit are seen', 'the front of the body are seen'],
      [', with the hair falling naturally', ''],
      ['No blood, wounds or bruises.', ''],
    ] as const
  ).reduce(
    (words, [from, to]) => words.replaceAll(from, to),
    boardPrompt(
      board,
      { who: robot.who, outfit: `${robot.parts} ${MACHINE}`, look: STYLE },
      false,
      wrong,
    ),
  );

const robotDir = join(outDir, 'robots');
const tries = (who: string, name: string) =>
  existsSync(robotDir)
    ? readdirSync(robotDir)
        .filter((file) => new RegExp(`^${who}-${name}-\\d+\\.png$`).test(file))
        .sort()
    : [];

async function paintRobot(ask: string): Promise<string> {
  const [who, name, ...said] = ask.split(':') as [string, string | undefined, ...string[]];
  const robot = ROBOTS[who];
  if (!robot) throw new Error(`No robot "${who}"`);
  mkdirSync(robotDir, { recursive: true });
  const keep = async (
    what: string,
    prompt: string,
    size: { width: number; height: number },
    pictures: Buffer[],
  ) => {
    const file = join(robotDir, `${who}-${what}-${tries(who, what).length + 1}`);
    const png = await paint({ name: `${who} ${what}`, prompt, ...size, pictures });
    writeFileSync(`${file}.png`, png);
    writeFileSync(`${file}.txt`, `${prompt}\n`);
    return { file: `${file}.png`, png };
  };
  if (name === 'sheet') {
    const { file, png } = await keep('sheet', sheetWords(robot), MODEL_SHEET_SIZE, [
      readFileSync(ROBOTS['player']!.sheet!),
    ]);
    await faceFrom(png);
    return file;
  }
  const sheet = readFileSync(robot.sheet ?? join(robotDir, tries(who, 'sheet').at(-1)!));
  const boards = boardsFor(robot.mix, robot.needs).filter((board) =>
    name ? board.name === name : !tries(who, board.name).length,
  );
  const done = await Promise.allSettled(
    boards.map(async (board) => {
      const over = await boardPicture(board);
      const { file, png } = await keep(board.name, boardWords(robot, board, said), BOARD_SIZE, [
        over,
        sheet,
      ]);
      const frames = await cutBoard(png, board, over);
      return `${file}: ${frames.map(({ id, overlap, fault }) => `${id} ${overlap.toFixed(2)}${fault ? ' !' : ''}`).join(', ')}`;
    }),
  );
  return done
    .map((one, n) =>
      one.status === 'fulfilled'
        ? one.value
        : `FAILED ${who} ${boards[n]!.name}: ${String(one.reason)}`,
    )
    .join('\n');
}

if (command === 'robot') {
  const asks = process.argv.slice(3);
  const done = await Promise.allSettled(asks.map(paintRobot));
  for (const [n, one] of done.entries())
    console.log(
      one.status === 'fulfilled' ? one.value : `FAILED ${asks[n]}: ${String(one.reason)}`,
    );
}

if (command === 'paint') await paintCommand();

/** The wall is painted this much larger than it is shown. */
const WALL_ASK = { width: 2560, height: 800 } as const;

if (command === 'guides') {
  mkdirSync(join(outDir, 'guides'), { recursive: true });
  const { width, height, floorTop } = GYM_WALL;
  const rect = (x: number, y: number, w: number, h: number, fill: string, more = '') =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
  const frame = (
    { x, y, w, h }: { x: number; y: number; w: number; h: number },
    by: number,
    fill: string,
  ) => rect(x - by, y - by, w + by * 2, h + by * 2, fill, 'rx="10"');
  const slats = Array.from({ length: 11 }, (_, n) =>
    rect(GATE.x, GATE.y + n * (GATE.h / 11), GATE.w, 4, '#3a4a5c'),
  ).join('');
  await sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WALL_ASK.width}" height="${WALL_ASK.height}" viewBox="0 0 ${width} ${height}">
${rect(0, 0, width, height, '#1b2a48')}
${rect(0, 0, width, 40, '#0f1a30')}
${CHUTES.map((x) => rect(x - CHUTE.w / 2, 0, CHUTE.w, CHUTE.bottom, '#b07a3a') + `<ellipse cx="${x}" cy="${CHUTE.bottom}" rx="${CHUTE.w / 2}" ry="12" fill="#05070c"/>`).join('')}
${frame(MONITOR, 20, '#8d97a6')}${rect(MONITOR.x, MONITOR.y, MONITOR.w, MONITOR.h, '#061018')}
${frame(GATE, 26, '#e0a92e')}${rect(GATE.x, GATE.y, GATE.w, GATE.h + 1, '#66788c')}${slats}
${rect(0, floorTop, width, height - floorTop, '#5b4a3c')}
<ellipse cx="${width / 2}" cy="${GYM_WALL.feet}" rx="620" ry="46" fill="#a8483a"/>
<ellipse cx="${width / 2}" cy="${GYM_WALL.feet}" rx="590" ry="40" fill="#2f5f73"/>
</svg>`),
  )
    .png()
    .toFile(join(outDir, 'guides/gym.png'));
  for (const [who, robot] of Object.entries(ROBOTS)) {
    const boards = boardsFor(robot.mix, robot.needs);
    console.log(
      who,
      boards
        .map(({ name, frames }) => `${name}: ${frames.map(({ id }) => id).join(' ')}`)
        .join(' | '),
    );
    for (const board of boards) {
      mkdirSync(join(outDir, 'guides'), { recursive: true });
      await sharp(await boardPicture(board)).toFile(
        join(outDir, 'guides', `${who}-${board.name}.png`),
      );
    }
  }
}

/** The paintings that ship, where it is not the only one. */
const CHOSEN = { gym: 'gym-1.png', scrap: 'scrap-1.png' } as const;
/** Whose the pieces on the scrap sheet are, row by row; all are drawn this
 * much smaller than they were painted. */
const SCRAP_ROWS = ['boxer', 'dancer', 'sumo'] as const;
const SCRAP_SCALE = 0.36;

interface ScrapPiece {
  data: Buffer;
  w: number;
  h: number;
}

/** The pieces of the scrap sheet, by the robot they come from. */
async function scrapPieces(): Promise<Record<string, ScrapPiece[]>> {
  const { data, w, h } = await cutFromGreen(readFileSync(join(outDir, CHOSEN.scrap)));
  const found: Record<string, ScrapPiece[]> = { boxer: [], dancer: [], sumo: [] };
  for (const { pixels, x: middle, y } of shapesOf({ data, w, h }, 40, 8000)) {
    const only = Buffer.alloc(data.length);
    let [left, top, right, bottom] = [w, h, 0, 0];
    for (const p of pixels) {
      data.copy(only, p * 4, p * 4, p * 4 + 4);
      const x = p % w;
      const row = (p - x) / w;
      [left, right] = [Math.min(left, x), Math.max(right, x + 1)];
      [top, bottom] = [Math.min(top, row), Math.max(bottom, row + 1)];
    }
    const size = {
      width: Math.round((right - left) * SCRAP_SCALE),
      height: Math.round((bottom - top) * SCRAP_SCALE),
    };
    const piece = {
      data: await sharp(only, { raw: { width: w, height: h, channels: 4 } })
        .extract({ left, top, width: right - left, height: bottom - top })
        .resize(size.width, size.height, { fit: 'fill', kernel: 'lanczos3' })
        .png()
        .toBuffer(),
      w: size.width,
      h: size.height,
    };
    // Every robot has cogs in it.
    if (y > (h * 2) / 3 && middle > (w * 3) / 4)
      for (const row of SCRAP_ROWS) found[row]!.push(piece);
    else found[SCRAP_ROWS[Math.floor((y / h) * 3)]!]!.push(piece);
  }
  // Twelve in all, and the cog three times.
  const count = SCRAP_ROWS.reduce((sum, row) => sum + found[row]!.length, 0);
  if (count !== 14) throw new Error(`${count - 2} pieces of scrap on the sheet, not 12`);
  return found;
}

if (command === 'pack') {
  const shipped = join(root, 'packages/web/src/gym/art');
  mkdirSync(shipped, { recursive: true });
  const about: Record<string, unknown> = {};
  await sharp(join(outDir, CHOSEN.gym))
    .resize(GYM_WALL.width, GYM_WALL.height, { fit: 'fill', kernel: 'lanczos3' })
    .removeAlpha()
    .webp({ quality: 84 })
    .toFile(join(shipped, 'gym.webp'));
  const scrap = await scrapPieces();
  await Promise.all(
    Object.entries(ROBOTS).map(async ([who, robot]) => {
      const boards = await Promise.all(
        boardsFor(robot.mix, robot.needs).map(async (board) => {
          const over = await boardPicture(board);
          const painting = readFileSync(join(robotDir, tries(who, board.name).at(-1)!));
          return { board, over, frames: await cutBoard(painting, board, over) };
        }),
      );
      const model = readFileSync(robot.sheet ?? join(robotDir, tries(who, 'sheet').at(-1)!));
      const { webp, frames, face } = await packFighter(boards, await faceFrom(model));
      const moves = movesOf(robot.mix);
      const missing = missingFrames(moves, frames).filter(robot.needs);
      if (missing.length) throw new Error(`${who} has no frame ${missing.join(', ')}`);
      // The scrap goes under the frames: a robot in another colour bursts into
      // parts of that colour.
      const { height } = await sharp(webp).metadata();
      const pieces: { x: number; y: number; w: number; h: number }[] = [];
      let x = 1;
      for (const { w, h } of scrap[who] ?? []) {
        pieces.push({ x, y: height, w, h });
        x += w + 2;
      }
      const under = Math.max(0, ...pieces.map(({ h }) => h + 1));
      const sheet = await sharp(webp)
        .extend({ bottom: under, background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .composite(
          pieces.map(({ x: left, y: top }, n) => ({ input: scrap[who]![n]!.data, left, top })),
        )
        .webp({ quality: 82, alphaQuality: 90, effort: 6 })
        .toFile(join(shipped, `${who}.webp`));
      if (sheet.height > SHEET_SIZE) throw new Error(`${who}: ${sheet.height} rows`);
      about[who] = { width: sheet.width, height: sheet.height, frames, moves, face, scrap: pieces };
      console.log(`${who}: ${sheet.width}x${sheet.height}, ${Math.round(sheet.size / 1024)} KB`);
    }),
  );
  const sorted = Object.fromEntries(Object.keys(ROBOTS).map((who) => [who, about[who]]));
  writeFileSync(
    join(shipped, 'art.json'),
    await format(JSON.stringify(sorted), { parser: 'json', printWidth: 100 }),
  );
}
