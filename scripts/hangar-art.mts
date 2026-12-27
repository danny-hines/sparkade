#!/usr/bin/env tsx
// Paints the hangar's own art (packages/web/src/hangar/art): the launch bay,
// the desk with its two monitors, the bare airframe and the robot arms. The
// hangar is a built-in room, so this is run by hand when its art changes,
// never by a kiosk or a job.
//
//   npx tsx scripts/hangar-art.mts guides
//   npx tsx scripts/hangar-art.mts paint --name <name> --prompt-file <txt>
//       --size <w>x<h> [--image <png>] [--ref <png> ...] [--tries <n>]
//   npx tsx scripts/hangar-art.mts practice-ship
//   npx tsx scripts/hangar-art.mts pack
//   npx tsx scripts/hangar-art.mts pack-side
//
// `guides` draws the flat colour plans the paintings are painted over, from
// the room's own layout. No calls. `paint` is ONE Muse Image 2.0 call (1 cent)
// a try, written to data/experiments/hangar-art/<name>-<try>.png with its
// prompt beside it, and recorded in the V2 spend ledger. `practice-ship` makes
// the monitor's own ship with the painter of the games' ships, rolls and all:
// three or four calls. `pack` cuts the chosen paintings out, sizes them for the
// screen and writes the files the shell ships. No calls. `pack-side` makes what
// is seen from the side in the hangar of a horizontal shooter out of the same
// paintings: a frame, a practice ship and the sky it flies in. No calls.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  ARM,
  BAY,
  DESK_Y,
  DOORS,
  LAUNCH,
  MAST,
  MASTS,
  NEWS,
  PAD,
  SIDE_BAY,
  SIM,
  SIM_SHIP_H,
  SIM_SHIP_W,
} from '../packages/archetypes/src/hangar/layout';
import {
  ROLL_BOARD,
  bestRollSheet,
  cutRollSheet,
  cutShip,
  packRoll,
  rollGuide,
} from '../packages/server/src/assets/shooter2-roll';
import { SHIP_SIZE } from '../packages/server/src/assets/shooter2-standins';
import { rollPrompt, shipPrompt } from '../packages/server/src/pipeline/shooter2-prompts';
import type { Shooter2World } from '../packages/server/src/pipeline/shooter2-world';
import { asSharp, cutOut, roomArtKit, root, sized, trimmed, type Cut } from './room-art-kit.mts';

const command = process.argv[2];
const { outDir, paint, paintCommand } = roomArtKit({
  folder: 'hangar-art',
  what: 'hangar art',
  budget: 'shooter-v2-trial',
  limitUsd: 5.4,
});

if (command === 'paint') await paintCommand();

if (command === 'practice-ship') {
  const world = {
    ship: {
      name: 'a stubby cream and orange training plane',
      look: 'a small friendly training aircraft with a plump cream-white hull, a dark reflective glass canopy, short broad rounded wings in cream with one wide bright orange band across each, orange wing tips, a small orange tail and one round brass engine nozzle at the stern',
      parts:
        'the same plump cream hull, dark canopy, short rounded cream wings with one orange band and orange tips, orange tail and brass nozzle',
      underside:
        'a plain smooth cream-grey belly with one long orange stripe down its middle and a few brass rivets',
      onTop: 'the dark glass canopy and the orange tail',
    },
  } as Shooter2World;
  const keep = async (file: string, make: () => Promise<Buffer>) => {
    const path = join(outDir, file);
    if (!existsSync(path)) writeFileSync(path, await make());
    return readFileSync(path);
  };
  const ship = await keep('practice-ship.png', () =>
    paint({
      name: 'practice ship',
      prompt: shipPrompt(world),
      width: SHIP_SIZE.width,
      height: SHIP_SIZE.height,
    }),
  );
  const guide = await rollGuide(await cutShip(ship));
  const sheets = await Promise.all(
    [1, 2].map(async (n) =>
      cutRollSheet(
        await keep(`practice-roll-${n}.png`, () =>
          paint({
            name: 'practice roll',
            prompt: rollPrompt(world),
            ...ROLL_BOARD,
            pictures: [guide.board, ship],
          }),
        ),
        guide,
      ),
    ),
  );
  for (const { worst, mirrored } of sheets) console.log({ worst, mirrored });
  const packed = await packRoll(bestRollSheet(sheets)!, guide);
  writeFileSync(join(outDir, 'practice-roll.webp'), packed.webp);
  console.log(`practice-roll.webp: frames of ${packed.frameWidth}x${packed.frameHeight}`);
}

/** The arm sheet is drawn this much larger than the room. */
const ARM_PX = 16;
/** Where each part of the arm lies on its sheet: its first joint. */
const ARM_PARTS = {
  upper: { x: 200, y: 230 },
  fore: { x: 200, y: 560 },
  torch: { x: 1080, y: 560 },
  carriage: { x: 1240, y: 230 },
} as const;

if (command === 'guides') {
  const dir = join(outDir, 'guides');
  mkdirSync(dir, { recursive: true });
  const draw = async (name: string, width: number, height: number, body: string) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`;
    await sharp(Buffer.from(svg))
      .png()
      .toFile(join(dir, `${name}.png`));
  };
  const room = (body: string) => `<g transform="scale(4)">${body}</g>`;
  const rect = (x: number, y: number, w: number, h: number, fill: string, more = '') =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;

  // The bay: wall, floor, masts and pad.
  await draw(
    'bay',
    2048,
    1200,
    room(
      rect(0, 0, 512, 300, '#16233f') +
        rect(196, 10, 120, 226, '#1f3157') +
        `<path d="M256 10 V236" stroke="#101a30" stroke-width="2"/>` +
        rect(0, 226, 512, 74, '#22304a') +
        MASTS.map(({ x }) =>
          rect(x - MAST.w / 2, MAST.top, MAST.w, MAST.bottom - MAST.top, '#5f7fb5'),
        ).join('') +
        MASTS.map(({ x }) => rect(x - 13, MAST.bottom - 8, 26, 10, '#4a6db5')).join('') +
        `<ellipse cx="${PAD.x}" cy="${PAD.y}" rx="${PAD.w / 2}" ry="${PAD.h / 2}" fill="#c08a3c"/>` +
        `<ellipse cx="${PAD.x}" cy="${PAD.y - 1}" rx="${PAD.w / 2 - 6}" ry="${PAD.h / 2 - 2.5}" fill="#3a4d6e"/>`,
    ),
  );

  // The desk and its monitors, on magenta.
  const monitor = ({ x, y, w, h, r }: typeof SIM | typeof NEWS) =>
    rect(x - 9, y - 9, w + 18, h + 19, '#4a6db5', 'rx="9"') +
    rect(x - 2.5, y - 2.5, w + 5, h + 5, '#c08a3c', `rx="${r + 2}"`) +
    rect(x, y, w, h, '#0a2024', `rx="${r}"`);
  await draw(
    'desk',
    2048,
    1200,
    `<rect width="2048" height="1200" fill="#ff00ff"/>` +
      room(
        monitor(SIM) +
          monitor(NEWS) +
          rect(0, DESK_Y, 512, 30, '#33497a') +
          rect(0, DESK_Y, 512, 3, '#c08a3c') +
          `<circle cx="${LAUNCH.x}" cy="${LAUNCH.y + 2}" r="${LAUNCH.r + 3}" fill="#c08a3c"/>` +
          `<circle cx="${LAUNCH.x}" cy="${LAUNCH.y}" r="${LAUNCH.r}" fill="#a8382c"/>`,
      ),
  );

  // The airframe, nose up: spine, ribs, wings, tail and two engine mounts.
  const k = 1536 / BAY.h;
  const w = Math.round((BAY.w * k) / 16) * 16;
  const line = (d: string, width = 22) =>
    `<path d="${d}" fill="none" stroke="#8fa9d6" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const c = w / 2;
  const ribs = [
    [250, 62],
    [380, 92],
    [520, 112],
    [660, 120],
    [800, 118],
    [940, 108],
    [1080, 94],
    [1220, 78],
    [1340, 66],
  ];
  await draw(
    'frame',
    w,
    1536,
    `<rect width="${w}" height="1536" fill="#ff00ff"/>` +
      line(
        `M${c} 70 C${c + 90} 260 ${c + 128} 560 ${c + 122} 760 S${c + 80} 1240 ${c + 62} 1400 H${c - 62} C${c - 80} 1240 ${c - 122} 960 ${c - 122} 760 S${c - 90} 260 ${c} 70Z`,
        26,
      ) +
      line(`M${c} 80 V1400`) +
      ribs.map(([y, half]) => line(`M${c - half!} ${y} H${c + half!}`, 18)).join('') +
      [1, -1]
        .map(
          (s) =>
            line(
              `M${c + s * 118} 640 L${c + s * 500} 860 V960 L${c + s * 116} 930 M${c + s * 230} 712 V940 M${c + s * 350} 780 V950 M${c + s * 118} 780 L${c + s * 500} 910`,
              20,
            ) +
            line(
              `M${c + s * 76} 1230 L${c + s * 250} 1340 V1410 L${c + s * 64} 1390 M${c + s * 160} 1290 V1400`,
              18,
            ),
        )
        .join(''),
  );

  // The arm, laid out flat: every part level, its first joint on the left.
  const joint = (x: number, y: number, r: number) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="#2b3140"/><circle cx="${x}" cy="${y}" r="${r * 0.42}" fill="#c08a3c"/>`;
  const link = ({ x, y }: { x: number; y: number }, length: number, thick: number) => {
    const to = x + length * ARM_PX;
    return (
      `<path d="M${x} ${y - thick} L${to} ${y - thick * 0.7} V${y + thick * 0.7} L${x} ${y + thick}Z" fill="#e58a2c"/>` +
      joint(x, y, thick * 1.25) +
      joint(to, y, thick)
    );
  };
  const { upper, fore, torch, carriage } = ARM_PARTS;
  await draw(
    'arm',
    1600,
    800,
    `<rect width="1600" height="800" fill="#ff00ff"/>` +
      link(upper, ARM.upper, 74) +
      link(fore, ARM.fore, 58) +
      `<path d="M${torch.x} ${torch.y - 44} H${torch.x + 110} L${torch.x + ARM.torch * ARM_PX} ${torch.y - 14} V${torch.y + 14} L${torch.x + 110} ${torch.y + 44} H${torch.x}Z" fill="#7a8bab"/>` +
      joint(torch.x, torch.y, 56) +
      `<rect x="${carriage.x - 130}" y="${carriage.y - 170}" width="260" height="340" rx="26" fill="#33497a"/>` +
      joint(carriage.x, carriage.y, 84),
  );
  console.log(`guides in ${dir}`);
}

if (command === 'pack') {
  const artDir = join(root, 'packages/web/src/hangar/art');
  mkdirSync(artDir, { recursive: true });
  const painting = (name: string) => join(outDir, `${name}.png`);
  const write = async (name: string, picture: sharp.Sharp, quality: number) => {
    const { width, height, size } = await picture
      .webp({ quality, alphaQuality: 90, effort: 6 })
      .toFile(join(artDir, name));
    console.log(`${name} ${width}x${height} ${Math.round(size / 1024)} KB`);
  };
  /** Canvas pixels per world unit. */
  const PX = 2;

  await write('bay.webp', sharp(painting('bay-1')).resize(512 * PX, 300 * PX), 88);
  await write(
    'sky.webp',
    sharp(painting('sky-1')).resize(DOORS.w * PX, DOORS.h * PX, { fit: 'cover' }),
    86,
  );

  // The desk, from just over its monitors down.
  const desk = await cutOut(painting('desk-b-1'));
  const deskTop = 112;
  await write(
    'desk.webp',
    sharp(await sized(desk, 512 * PX, 300 * PX)).extract({
      left: 0,
      top: deskTop * PX,
      width: 512 * PX,
      height: (300 - deskTop) * PX,
    }),
    88,
  );

  // The practice range: its last rows run over into its first, so it scrolls
  // without a seam.
  const w = SIM.w * PX;
  const sea = await sharp(painting('range-1'))
    .resize({ width: w })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const over = 80;
  const h = sea.info.height - over;
  const loop = Buffer.from(sea.data.subarray(0, w * h * 3));
  for (let y = 0; y < over; y++)
    for (let at = 0; at < w * 3; at++) {
      const k = y / over;
      loop[y * w * 3 + at] = Math.round(
        loop[y * w * 3 + at]! * k + sea.data[(y + h) * w * 3 + at]! * (1 - k),
      );
    }
  await write('range.webp', sharp(loop, { raw: { width: w, height: h, channels: 3 } }), 84);

  // Everything that moves, on one sheet.
  interface Part {
    name: string;
    png: Buffer;
    w: number;
    h: number;
    /** Its first joint, from its top left corner, for a part that turns. */
    joint?: { x: number; y: number };
  }
  const parts: Part[] = [];
  const add = async (name: string, cut: Cut, width: number, height: number) => {
    const [pw, ph] = [Math.round(width), Math.round(height)];
    parts.push({ name, png: await sized(cut, pw, ph), w: pw, h: ph });
  };
  const frame = await trimmed(await cutOut(painting('frame-2')));
  const fit = Math.min((BAY.w * PX) / frame.width, (BAY.h * PX) / frame.height);
  await add('frame', frame, frame.width * fit, frame.height * fit);

  // The arm turns, so its parts are kept at twice the screen's density.
  const arm = await cutOut(painting('arm-1'));
  const armBoxes = {
    upper: { left: 80, top: 100, width: 896, height: 256 },
    fore: { left: 96, top: 464, width: 768, height: 192 },
    torch: { left: 1008, top: 480, width: 352, height: 160 },
    carriage: { left: 1088, top: 48, width: 304, height: 368 },
  };
  for (const [name, box] of Object.entries(armBoxes)) {
    const shrink = (PX * 2) / ARM_PX;
    const png = await sharp(arm.data, {
      raw: { width: arm.width, height: arm.height, channels: 4 },
    })
      .extract(box)
      .png()
      .toBuffer();
    const at = ARM_PARTS[name as keyof typeof ARM_PARTS];
    const [pw, ph] = [box.width * shrink, box.height * shrink];
    parts.push({
      name,
      png: await sharp(png).resize(pw, ph, { kernel: 'lanczos3' }).png().toBuffer(),
      w: pw,
      h: ph,
      joint: { x: (at.x - box.left) * shrink, y: (at.y - box.top) * shrink },
    });
  }

  const targets = await cutOut(painting('targets-1'));
  const kinds = [
    ['bullseye', 21],
    ['drone', 20],
    ['balloon', 25],
    ['guard', 27],
    ['star', 14],
    ['rock', 22],
  ] as const;
  for (const [n, [name, side]] of kinds.entries()) {
    const col = n % 3;
    const row = Math.floor(n / 3);
    const cut = await trimmed(targets, {
      x0: col / 3,
      x1: (col + 1) / 3,
      // The balloon's basket hangs below the middle of the sheet.
      y0: row ? 0.545 : 0,
      y1: row ? 1 : 0.545,
    });
    const k = (side * PX) / Math.max(cut.width, cut.height);
    await add(name, cut, cut.width * k, cut.height * k);
  }

  // The practice ship's roll: nine frames, packed by the games' own painter.
  const roll = sharp(join(outDir, 'practice-roll.webp'));
  const { width: rollW = 0, height: rollH = 0 } = await roll.metadata();
  const shrink = (SIM_SHIP_H * PX) / 104;
  const frameW = Math.round((rollW / 9) * shrink);
  const frameH = Math.round(rollH * shrink);
  parts.push({
    name: 'roll',
    png: await roll
      .resize(frameW * 9, frameH, { fit: 'fill' })
      .png()
      .toBuffer(),
    w: frameW * 9,
    h: frameH,
  });

  // In rows, tallest first, two pixels apart.
  const sheetW = 760;
  const boxes: Record<string, object> = {};
  const placed: sharp.OverlayOptions[] = [];
  let [x, y, row] = [0, 0, 0];
  for (const { name, png, w: pw, h: ph, joint } of parts.sort((a, b) => b.h - a.h)) {
    if (x + pw > sheetW) {
      x = 0;
      y += row + 2;
      row = 0;
    }
    placed.push({ input: png, left: x, top: y });
    boxes[name] = { x, y, w: pw, h: ph, ...(joint ? { joint } : {}) };
    x += pw + 2;
    row = Math.max(row, ph);
  }
  await write(
    'parts.webp',
    sharp(
      await sharp({
        create: { width: sheetW, height: y + row, channels: 4, background: '#00000000' },
      })
        .composite(placed)
        .png()
        .toBuffer(),
    ),
    90,
  );
  const art = { deskTop, parts: boxes, roll: { frameWidth: frameW, frameHeight: frameH } };
  writeFileSync(join(artDir, 'art.json'), `${JSON.stringify(art, null, 2)}\n`);
}

if (command === 'pack-side') {
  const artDir = join(root, 'packages/web/src/hangar/art');
  const PX = 2;
  const write = async (name: string, picture: sharp.Sharp, quality: number) => {
    const { width, height, size } = await picture
      .webp({ quality, alphaQuality: 95, effort: 6 })
      .toFile(join(artDir, name));
    console.log(`${name} ${width}x${height} ${Math.round(size / 1024)} KB`);
  };

  // The painted airframe lies on its side, nose right. Its body, its two engine
  // mounts and one tail fin are what is seen of it from there; the wing on our
  // side comes toward us, so it is short.
  const lying = await asSharp(await cutOut(join(outDir, 'frame-2.png')))
    .rotate(90)
    .png()
    .toBuffer();
  const { width: w = 0, height: h = 0 } = await sharp(lying).metadata();
  // Outlines in a picture 900 wide.
  const k = w / 900;
  const piece = (outline: string) =>
    sharp(lying)
      .composite([
        {
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><path transform="scale(${k})" d="${outline}" fill="#fff"/></svg>`,
          ),
          blend: 'dest-in',
        },
      ])
      .png()
      .toBuffer();
  const body = await piece(
    'M60 283 L112 283 V250 H166 V283 L186 268 L330 252 L332 243 H374 L376 249 L504 245 L506 236 H542 L544 248 L700 268 L880 315 V352 L700 396 L544 416 L542 424 H506 L504 419 L376 414 L374 422 H332 L330 411 L186 397 L172 384 L158 398 V413 H112 V380 L60 380Z',
  );
  const fin = await piece('M60 170 H190 V285 H60Z');
  const wing = await piece('M318 402 H376 L506 402 H545 V640 H318Z');
  const wingTop = Math.round(398 * k);
  const shortWing = await sharp(wing)
    .extract({ left: 0, top: wingTop, width: w, height: h - wingTop })
    .resize(w, Math.round((h - wingTop) * 0.36), { fit: 'fill' })
    .png()
    .toBuffer();
  const side = await sharp({ create: { width: w, height: h, channels: 4, background: '#0000' } })
    .composite([
      { input: fin, left: 0, top: 0 },
      { input: body, left: 0, top: 0 },
      { input: shortWing, left: 0, top: wingTop },
    ])
    .raw()
    .toBuffer();
  const frame = await trimmed({ data: side, width: w, height: h });
  const fit = Math.min((SIDE_BAY.w * PX) / frame.width, (SIDE_BAY.h * PX) / frame.height);
  const framePng = await sized(frame, frame.width * fit, frame.height * fit);
  const { width: fw = 0, height: fh = 0 } = await sharp(framePng).metadata();

  // The practice ship is on its side in the middle of its own roll.
  const roll = sharp(join(outDir, 'practice-roll.webp'));
  const { width: rollW = 0, height: rollH = 0 } = await roll.metadata();
  const one = rollW / 9;
  const turned = await sharp(
    await roll
      .extract({ left: Math.round(one * 2), top: 0, width: Math.floor(one), height: rollH })
      .rotate(90)
      .png()
      .toBuffer(),
  )
    .flip()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ship = await trimmed({
    data: turned.data,
    width: turned.info.width,
    height: turned.info.height,
  });
  const [sw, sh] = [SIM_SHIP_W * PX, (SIM_SHIP_W * PX * ship.height) / ship.width];
  const shipPng = await sized(ship, sw, sh);

  await write(
    'side-parts.webp',
    sharp(
      await sharp({
        create: { width: fw, height: fh + 2 + Math.round(sh), channels: 4, background: '#0000' },
      })
        .composite([
          { input: framePng, left: 0, top: 0 },
          { input: shipPng, left: 0, top: fh + 2 },
        ])
        .png()
        .toBuffer(),
    ),
    92,
  );

  // The sky behind the doors, dimmed for a monitor. It is followed by its own
  // mirror image, so it goes round without a seam.
  const tall = SIM.h * PX;
  const sky = await sharp(join(outDir, 'sky-1.png'))
    .extract({ left: 0, top: 330, width: 1024, height: 700 })
    .resize({ height: tall })
    .modulate({ brightness: 0.46, saturation: 0.85 })
    .toBuffer({ resolveWithObject: true });
  await write(
    'side-range.webp',
    sharp({
      create: { width: sky.info.width * 2, height: tall, channels: 3, background: '#000' },
    }).composite([
      { input: sky.data, left: 0, top: 0 },
      { input: await sharp(sky.data).flop().toBuffer(), left: sky.info.width, top: 0 },
    ]),
    82,
  );
  writeFileSync(
    join(artDir, 'side.json'),
    `${JSON.stringify(
      {
        frame: { x: 0, y: 0, w: fw, h: fh },
        trainer: { x: 0, y: fh + 2, w: sw, h: Math.round(sh) },
      },
      null,
      2,
    )}\n`,
  );
}
