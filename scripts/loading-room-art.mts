#!/usr/bin/env tsx
// Paints the loading room's own art (packages/web/src/loading-room/art): the
// robot, the room and everything in it. The room is a built-in game, so this
// is run by hand when its art changes, never by a kiosk or a job.
//
//   npx tsx scripts/loading-room-art.mts paint --name <name> --prompt-file <txt>
//       --size <w>x<h> [--image <png>] [--ref <png> ...] [--tries <n>]
//   npx tsx scripts/loading-room-art.mts robot --sheet <png> [--dry]
//
//   npx tsx scripts/loading-room-art.mts pack
//
// `pack` cuts the chosen paintings (PICKS) out, sets them in place and writes
// the files the room ships with. No calls.
//
// `robot` redraws a mannequin of the body library as the robot of that model
// sheet, through the pipeline that makes every player's hero (about 7 cents;
// --dry sends nothing and writes the first prompt).
//
// Each try is ONE Muse Image 2.0 call (1 cent), written to
// data/experiments/loading-room-art/<name>-<try>.png with its prompt beside
// it, and recorded in the V2 spend ledger. Only the prompt and the given
// pictures are sent. The key is read from .env and never printed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import {
  CHARACTER_SHEET_LABEL,
  faceMasksFromSam,
  mockFaceSegment,
  type ImageEditFn,
} from '../packages/server/src/assets/character-pipelines/index';
import {
  choosePlatformer2Body,
  makePlatformer2Hero,
} from '../packages/server/src/pipeline/platformer2-hero';
import { editImageWith, parseImageEditModel } from '../packages/server/src/providers/image-edit';
import {
  META_SAM_PRICE_PER_IMAGE_USD,
  MetaSamAdapter,
} from '../packages/server/src/providers/meta-sam';
import { ConfigStore } from '../packages/server/src/storage/config';
import {
  arg,
  asSharp,
  cutOut,
  inBand,
  roomArtKit,
  root,
  sized,
  trimmed,
  type Cut,
} from './room-art-kit.mts';

const args = process.argv.slice(2);
const { outDir, spend, paintCommand } = roomArtKit({
  folder: 'loading-room-art',
  what: 'loading room art',
  budget: 'loading-room-art',
});

if (args[0] === 'paint') await paintCommand();

/** The hero prompts speak of a person; the robot has no hair, skin or face. */
const forRobot = (prompt: string): string =>
  (
    [
      [
        /the same face, hair colour, hairstyle and hair length, skin tone, /g,
        'the same helmet-like head with its wide black visor and two glowing cyan eyes, ',
      ],
      [
        /with the same face, hair, skin tone, outfit and colours/g,
        'with the same head, visor, eyes, plates, joints and colours',
      ],
      [/\bthe same face, /g, 'the same visor, '],
      [/\bhero in their outfit\b/g, 'robot'],
      [/Bare-headed: no hat[^.]*\. Hands empty:[^.]*\./g, 'Hands empty.'],
      [
        /the same outfit pieces in the same colours and the same places \([^)]*\)/g,
        'the same plates, joints and lamps in the same colours and the same places',
      ],
      [/same outfit, same colours, same accessories/g, 'same plates, same colours, same lamps'],
      [
        /visible folds and material detail in the cloth and leather/g,
        'panel seams, rivets and lightly worn enamel',
      ],
      [/\bhero\b/g, 'robot'],
    ] as [RegExp, string][]
  ).reduce((text, [from, to]) => text.replace(from, to), prompt);

const ROBOT =
  'a friendly slim workshop robot: smooth cream helmet-like head with a wide glossy black visor, two glowing cyan eyes and round orange ear caps; cream enamel plates on the chest, upper arms, thighs and shins; bold orange shoulders, forearms, knees and boots; dark charcoal joints, midriff and hands; one round amber lamp on the chest. It is a machine in every part: no skin, hair, cloth or human face.';

if (args[0] === 'robot') {
  const dry = args.includes('--dry');
  const sheet = readFileSync(resolve(arg('sheet')!));
  const dir = join(outDir, arg('name') ?? 'robot-hero');
  mkdirSync(dir, { recursive: true });
  const config = new ConfigStore(join(root, 'data')).get();
  const sam = new MetaSamAdapter({
    baseUrl: config.imageGeneration.baseUrl,
    apiKeyEnv: config.imageGeneration.apiKeyEnv,
    timeoutMs: config.imageGeneration.timeoutMs,
  });
  const model = parseImageEditModel('meta:muse-image-2.0');
  const edit: ImageEditFn = async (request) => {
    if (request.label === CHARACTER_SHEET_LABEL) return sheet;
    const prompt = forRobot(
      request.references ? `${request.prompt}\n\n${request.references.words}` : request.prompt,
    );
    const name = request.label.replace(/[^a-z0-9]+/gi, '-');
    writeFileSync(join(dir, `${name}.txt`), prompt);
    writeFileSync(join(dir, `${name}-in.png`), request.image);
    if (dry) throw new Error('dry run');
    const answer = await editImageWith(model, {
      prompt,
      image: request.image,
      width: request.width,
      height: request.height,
      ...(request.references ? { references: request.references.pictures } : {}),
    });
    spend(`robot ${request.label}`, answer.costUsd ?? 0.01);
    writeFileSync(join(dir, `${name}-out.png`), answer.png);
    return answer.png;
  };
  const options = {
    library: join(root, 'data/experiments/body-library'),
    pipelineId: 'sheet-repaint',
    model: 'muse-image-2.0',
    seed: 'loading-room-robot',
    mock: false,
    style: 'painted' as const,
    references: true,
    forceBodyId: arg('body') ?? 'mannequin-01',
  };
  const kit = { heroConcept: ROBOT, playStyle: 'acrobat' as const, abilityLoadout: [] };
  const pick = await choosePlatformer2Body({ prompt: ROBOT, heroConcept: ROBOT }, options, {});
  const hero = await makePlatformer2Hero(pick, { image: sheet, kind: 'picture' }, kit, options, {
    edit,
    segment: async (request) => {
      if (dry) return mockFaceSegment(request);
      const answer = await sam.segmentImage(request.image, 'black visor');
      spend(`robot ${request.label} (segmentation)`, META_SAM_PRICE_PER_IMAGE_USD);
      return faceMasksFromSam(answer.masks);
    },
  });
  for (const [scale, png] of hero.sheets) writeFileSync(join(dir, `sheet-${scale}x.png`), png);
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(hero.manifest, null, 2)}\n`);
  writeFileSync(join(dir, 'record.json'), `${JSON.stringify(hero.record, null, 2)}\n`);
  console.log(hero.record.outcome, hero.record.fallback, hero.record.reasons);
  console.log(hero.record.flaggedFrames);
}

// ---------------------------------------------------------------------- pack

/** Pixels of the shipped pictures per world unit: the room's own zoom. */
const PX = 4;

if (args[0] === 'pack') {
  const { ROOM_W, ROOM_H, ROOM_TILES, FLOOR_Y, BELT_LEFT, BELT_RIGHT, BELT_Y, NOZZLE } =
    await import('../packages/archetypes/src/loading-room/layout');
  const shipDir = join(root, 'packages/web/src/loading-room/art');
  mkdirSync(shipDir, { recursive: true });
  const webp = async (name: string, png: Buffer | Sharp, quality = 88) => {
    const file = join(shipDir, `${name}.webp`);
    const info = await (Buffer.isBuffer(png) ? sharp(png) : png)
      .webp({ quality, alphaQuality: 95, effort: 6 })
      .toFile(file);
    console.log(`${name}.webp ${info.width}x${info.height} ${Math.round(info.size / 1024)} KB`);
  };
  const [machine, tank, pipe, belt, shelves, props, props2, door, scraps] = await Promise.all(
    [
      'machine-1.png',
      'tank-2.png',
      'pipe-2.png',
      'belt-1.png',
      'shelves-2.png',
      'props-1.png',
      'props-2.png',
      'doors-1.png',
      'scraps-1.png',
    ].map((file) => cutOut(join(outDir, file))),
  );

  // --- The room that stands still, one picture as large as the level.
  const layers: { input: Buffer; left: number; top: number }[] = [];
  const put = (input: Buffer, x: number, y: number, on = layers) =>
    on.push({ input, left: Math.round(x * PX), top: Math.round(y * PX) });

  // Legs under the belt.
  const [leg] = await inBand(shelves!, 0.52, 1);
  const legH = FLOOR_Y - BELT_Y - 14;
  const legW = (leg!.width / leg!.height) * legH;
  const legPicture = await sized(leg!, legW * PX, legH * PX);
  for (let x = BELT_LEFT + 26; x < BELT_RIGHT - 20; x += 79)
    put(legPicture, x - legW / 2, BELT_Y + 14);

  // The belt: its two ends, and the rollers between repeated to its length.
  const bar = await trimmed(belt!);
  const end = Math.round(bar.height * 1.16);
  const piece = async (left: number, width: number, w: number) =>
    asSharp(bar)
      .extract({ left, top: 0, width, height: bar.height })
      .resize(Math.round(w), 16 * PX, { fit: 'fill', kernel: 'lanczos3' })
      .png()
      .toBuffer();
  const endW = Math.round((end / bar.height) * 16 * PX);
  const between = (BELT_RIGHT - BELT_LEFT) * PX - endW * 2;
  const repeats = 3;
  const cuts = Array.from({ length: repeats + 1 }, (_, i) => Math.round((between * i) / repeats));
  put(await piece(0, end, endW), BELT_LEFT, BELT_Y);
  for (let i = 0; i < repeats; i++)
    put(
      await piece(end, bar.width - end * 2, cuts[i + 1]! - cuts[i]!),
      BELT_LEFT + (endW + cuts[i]!) / PX,
      BELT_Y,
    );
  put(await piece(bar.width - end, end, endW), BELT_RIGHT - endW / PX, BELT_Y);

  // Machine, tank and pipe were painted over guides drawn at these places.
  const placed = (cut: Cut, scale: number) =>
    sized(cut, (cut.width / scale) * PX, (cut.height / scale) * PX);
  put(await placed(machine!, 11), 36, 40);
  put(await placed(tank!, 9), 578, 8);
  const pipePicture = await placed(pipe!, 12);
  put(pipePicture, 484, 6);

  // Floor, walls and ceiling: one long painted deck, turned to each side.
  const deckRaw = sharp(join(outDir, 'ground/raw-2.png')).ensureAlpha();
  const { data: ground, info: groundInfo } = await deckRaw
    .raw()
    .toBuffer({ resolveWithObject: true });
  const isAir = (x: number, y: number) => {
    const at = (y * groundInfo.width + x) * 4;
    return Math.min(ground[at]!, ground[at + 2]!) - ground[at + 1]! > 90;
  };
  const tops: number[] = [];
  for (let x = 60; x < 2660; x += 7) {
    let y = 1100;
    while (y > 420 && !isAir(x, y)) y--;
    tops.push(y + 1);
  }
  const deckTop = tops.sort((a, b) => a - b)[Math.floor(tops.length / 2)]! + 2;
  const deck = await sharp(join(outDir, 'ground/raw-2.png'))
    .extract({ left: 40, top: deckTop, width: 2640, height: 110 })
    .resize(ROOM_W * PX, (ROOM_H - FLOOR_Y) * PX, { fit: 'fill', kernel: 'lanczos3' })
    .ensureAlpha()
    .png()
    .toBuffer();
  const strip = (left: number, width: number) =>
    sharp(deck).extract({ left, top: 0, width, height: 16 * PX });
  const wallLength = (FLOOR_Y - 16) * PX;
  put(
    await strip(0, ROOM_W * PX)
      .flip()
      .png()
      .toBuffer(),
    0,
    0,
  );
  put(await strip(300, wallLength).rotate(90).png().toBuffer(), 0, 16);
  put(await strip(1500, wallLength).rotate(-90).png().toBuffer(), ROOM_W - 16, 16);
  put(deck, 0, FLOOR_Y);

  // Shelves, each cut from the nearest length and set to its own.
  const shelfLayers: typeof layers = [];
  const [long] = await inBand(shelves!, 0, 0.22);
  const [middle, short] = await inBand(shelves!, 0.24, 0.48);
  const SHELF_H = 9.5;
  /** The end brackets stand this much above the planks. */
  const BRACKET = 0.5;
  for (const [y, row] of ROOM_TILES.entries())
    for (const run of row.matchAll(/=+/g)) {
      const tiles = run[0].length;
      const cut = tiles >= 6 ? long! : tiles >= 4 ? middle! : short!;
      put(
        await sized(cut, tiles * 16 * PX, SHELF_H * PX),
        run.index * 16,
        y * 16 - BRACKET,
        shelfLayers,
      );
    }
  layers.push(...shelfLayers);

  // Crates.
  const rowTwo = await inBand(props!, 0.36, 0.68);
  const crates = [rowTwo[3]!, (await inBand(props2!, 0.36, 0.68))[3]!];
  for (const [y, row] of ROOM_TILES.entries())
    for (let x = 1; x < row.length - 1; x++)
      if (row[x] === '#' && y > 0 && y < 11)
        put(await sized(crates[(x + y) % 2]!, 16 * PX, 16 * PX), x * 16, y * 16);

  const blank = (width: number, height: number) =>
    sharp({
      create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    });
  const room = await blank(ROOM_W * PX, ROOM_H * PX)
    .composite(layers)
    .png()
    .toBuffer();
  await webp('room', room);

  // --- The shine and brass of the pipe and the tank, laid over the pieces
  // inside them, so a piece is seen behind the glass.
  const GLASS = { x: 484, y: 6, w: 268, h: 116 };
  // The pipe's hood is metal, so from `solidFrom` down only its dark opening
  // shows what is inside.
  const sheen = async (
    png: Buffer,
    opaqueBrass: boolean,
    dark: number,
    range: number,
    solidFrom = Infinity,
  ) => {
    const { data, info } = await sharp(png)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let at = 0; at < data.length; at += 4) {
      const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!];
      const glass = b > r + 12 || Math.max(r, g, b) < 60;
      const shine = Math.max(0, Math.min(0.85, (Math.max(r, g, b) - dark) / range));
      const row = Math.floor(at / 4 / info.width);
      const inOpening = row >= solidFrom + 22 * PX && Math.max(r, g, b) < 60;
      const solid = row >= solidFrom && !inOpening;
      data[at + 3] = Math.round(data[at + 3]! * (!solid && (glass || !opaqueBrass) ? shine : 1));
    }
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .png()
      .toBuffer();
  };
  const inTank = { x: 596, y: 21, w: 139, h: 96 };
  const tankSheen = await sharp(await sheen(await placed(tank!, 9), false, 105, 110))
    .extract({
      left: (inTank.x - 578) * PX,
      top: (inTank.y - 8) * PX,
      width: inTank.w * PX,
      height: inTank.h * PX,
    })
    .png()
    .toBuffer();
  const inGlass = (x: number, y: number) => ({
    left: Math.round((x - GLASS.x) * PX),
    top: Math.round((y - GLASS.y) * PX),
  });
  // Nothing of the pipe is laid over the shelf that passes in front of it.
  const inFront = await blank(ROOM_W * PX, ROOM_H * PX)
    .composite(shelfLayers)
    .png()
    .toBuffer();
  const glass = await blank(GLASS.w * PX, GLASS.h * PX)
    .composite([
      { input: tankSheen, ...inGlass(inTank.x, inTank.y) },
      {
        input: await sharp(await sheen(pipePicture, true, 95, 150, (61 - 6) * PX))
          .extract({ left: 0, top: 0, width: 156 * PX, height: 92 * PX })
          .png()
          .toBuffer(),
        ...inGlass(484, 6),
      },
      {
        input: await sharp(inFront)
          .extract({
            left: GLASS.x * PX,
            top: GLASS.y * PX,
            width: GLASS.w * PX,
            height: GLASS.h * PX,
          })
          .png()
          .toBuffer(),
        left: 0,
        top: 0,
        blend: 'dest-out',
      },
    ])
    .png()
    .toBuffer();
  await webp('glass', glass);

  // --- The hall behind, which moves more slowly than the room.
  await webp('hall', sharp(join(outDir, 'hall-2.png')).resize(1792, 701, { fit: 'fill' }), 84);

  // --- Everything that moves, on one sheet, with where each piece is.
  const [cog, duck, spring, cube] = await inBand(props!, 0, 0.35);
  const [nut, record, plan] = rowTwo;
  const [pad, button, pressed] = await inBand(props!, 0.69, 1);
  const lift = (await inBand(props2!, 0.69, 1))[3]!;
  const lamp = await asSharp(tank!)
    .extract({
      left: Math.round((632 - 578 - 5.6) * 9),
      top: Math.round((142 - 8 - 5.6) * 9),
      width: 101,
      height: 101,
    })
    .raw()
    .toBuffer();
  // The same lamp, lit green: only its red glass changes.
  for (let at = 0; at < lamp.length; at += 4) {
    const [r, g, b] = [lamp[at]!, lamp[at + 1]!, lamp[at + 2]!];
    if (r > g * 1.7 && r > b * 1.7) {
      lamp[at] = Math.round(g * 0.9);
      lamp[at + 1] = r;
      lamp[at + 2] = Math.round(b + r * 0.3);
    }
    const from = Math.hypot(((at / 4) % 101) - 50, Math.floor(at / 4 / 101) - 50);
    lamp[at + 3] = from < 44 ? 255 : from < 47 ? Math.round((255 * (47 - from)) / 3) : 0;
  }
  // The pipe's open end by itself, to lay over what floats behind it.
  const nozzle = await sharp(pipePicture)
    .extract({
      left: (NOZZLE.x - 484) * PX,
      top: (NOZZLE.y - 6) * PX,
      width: NOZZLE.w * PX,
      height: NOZZLE.h * PX,
    })
    .raw()
    .toBuffer();
  const scrap = (col: number, row: number) =>
    trimmed(scraps!, { x0: col / 4, x1: (col + 1) / 4, y0: row / 2, y1: (row + 1) / 2 });
  /** Each sprite and the height it is drawn at, in pixels. */
  const sprites: [string, Cut, number][] = [
    ['cog', cog!, 160],
    ['duck', duck!, 96],
    ['spring', spring!, 96],
    ['cube', cube!, 96],
    ['nut', nut!, 128],
    ['record', record!, 128],
    ['plan', plan!, 112],
    ['pad', pad!, 128],
    ['button', button!, 64],
    ['buttonDown', pressed!, 50],
    ['lift', lift, 60],
    ['lampGreen', { data: lamp, width: 101, height: 101 }, 48],
    ['door', await trimmed(door!), 180],
    ['nozzle', { data: nozzle, width: NOZZLE.w * PX, height: NOZZLE.h * PX }, NOZZLE.h * PX],
    ['scrapHead', await scrap(0, 0), 56],
    ['scrapChest', await scrap(1, 0), 56],
    ['scrapArm', await scrap(2, 0), 68],
    ['scrapShoulder', await scrap(3, 0), 40],
    ['scrapThigh', await scrap(0, 1), 68],
    ['scrapBoot', await scrap(1, 1), 40],
    ['scrapMiddle', await scrap(2, 1), 40],
    ['scrapCog', await trimmed(scraps!, { x0: 0.8, x1: 0.9, y0: 0.6, y1: 0.78 }), 28],
  ];
  const SHEET_W = 1024;
  const where: Record<string, { x: number; y: number; w: number; h: number }> = {};
  const onSheet: { input: Buffer; left: number; top: number }[] = [];
  let x = 2;
  let y = 2;
  let rowH = 0;
  for (const [name, cut, h] of sprites) {
    const w = Math.round((cut.width / cut.height) * h);
    if (x + w + 2 > SHEET_W) {
      x = 2;
      y += rowH + 4;
      rowH = 0;
    }
    onSheet.push({ input: await sized(cut, w, h), left: x, top: y });
    where[name] = { x, y, w, h };
    x += w + 4;
    rowH = Math.max(rowH, h);
  }
  await webp(
    'props',
    await blank(SHEET_W, y + rowH + 2)
      .composite(onSheet)
      .png()
      .toBuffer(),
    90,
  );

  // --- The robot: only what the room plays, at the size the game draws a hero
  // (a sheet pixel to a screen pixel).
  const manifest = JSON.parse(readFileSync(join(outDir, 'robot-hero/manifest.json'), 'utf8'));
  const { idle, run, jump } = manifest.animations;
  const kept = {
    ...manifest,
    id: 'loading-room-robot',
    scales: [1],
    animations: { idle, run, jump },
  };
  await webp(
    'robot',
    sharp(join(outDir, 'robot-hero/sheet-1x.png')).extract({
      left: 0,
      top: 0,
      width: manifest.frame.width * 8,
      height: manifest.frame.height * 3,
    }),
    90,
  );
  writeFileSync(
    join(shipDir, 'art.json'),
    `${JSON.stringify({ props: where, glass: GLASS, robot: kept }, null, 2)}\n`,
  );
}
