#!/usr/bin/env tsx
// Paints the test track's own art (packages/web/src/test-track/art): the
// workshop robot in its kart, the workshop's floor and the toy track laid out on
// it. The test track is a built-in room, so this is run by hand when its art
// changes, never by a kiosk or a job.
//
//   npx tsx scripts/track-art.mts guides
//   npx tsx scripts/track-art.mts paint <robot|floor|track> [tries]
//   npx tsx scripts/track-art.mts pack
//
// `guides` draws the flat plans the floor and the track are painted over. No
// calls. `paint` is one Muse Image 2.0 call (1 cent) a try, recorded in the V2
// spend ledger. `pack` makes the files the shell ships out of the chosen
// paintings, and out of the workshop's own (scripts/loading-room-art.mts): its
// shelves all round, its toys, its doors and the wood of its shelves. No calls.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { boardPicture, boardSize, racerBoard } from '../packages/server/src/assets/racing2-boards';
import { sharedPicture } from '../packages/server/src/assets/racing2-places';
import { cutRacer, packRacers } from '../packages/server/src/assets/racing2-racers';
import { racerPrompt } from '../packages/server/src/pipeline/racing2-prompts';
import { cutOut, inBand, roomArtKit, root, sized, trimmed, type Cut } from './room-art-kit.mts';

const [command, what, tries] = process.argv.slice(2);
const { outDir, paint } = roomArtKit({
  folder: 'track-art',
  what: 'test track art',
  budget: 'racing-v2-room',
  // Danny said "Build the room" to at most 25 cents.
  limitUsd: 0.25,
});
const workshop = (name: string) => join(root, 'data/experiments/loading-room-art', name);

// ------------------------------------------------------------------- guides

/** The floor repeats after this many pixels both ways, and is drawn `MORE` past
 * them on every side. */
const TILE = 1024;
const MORE = 128;
const BOARDS = 8;
/** The track is a long strip that repeats after `period`, and more. */
const TRACK = { width: 1280, height: 3136, period: 2816, sections: 8, kerb: 84 };

/** Numbers that look random and are always the same. */
function dice(seed: number) {
  let s = seed;
  return (low: number, high: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return low + ((high - low) * (s >>> 8)) / 0xffffff;
  };
}

function floorGuide(): string {
  const roll = dice(4);
  const h = TILE / BOARDS;
  const rows = Array.from({ length: BOARDS }, (_, r) => {
    const ends = [roll(40, 360), roll(560, 900)];
    return ends.map((x, n) => {
      const next = n ? ends[0]! + TILE : ends[1]!;
      const t = roll(0.82, 1.14);
      const [red, green, blue] = [96, 66, 58].map((v) => Math.round(v * t));
      return { x, y: r * h, w: next - x, fill: `rgb(${red},${green},${blue})` };
    });
  }).flat();
  const all: string[] = [];
  for (const dy of [-TILE, 0, TILE])
    for (const dx of [-TILE, 0, TILE])
      for (const { x, y, w, fill } of rows) {
        const [X, Y] = [x + dx + MORE, y + dy + MORE];
        const screw = (sx: number, sy: number) =>
          `<circle cx="${sx}" cy="${sy}" r="6" fill="#2a1c22"/>`;
        all.push(
          `<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="${fill}" stroke="#1e141c" stroke-width="7"/>`,
          ...[X + 18, X + w - 18].flatMap((sx) => [screw(sx, Y + 24), screw(sx, Y + h - 24)]),
        );
      }
  const side = TILE + 2 * MORE;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">${all.join('')}</svg>`;
}

function trackGuide(): string {
  const { width, height, period, sections, kerb } = TRACK;
  const long = period / sections;
  const parts: string[] = [`<rect width="${width}" height="${height}" fill="#c99b5e"/>`];
  for (let n = 0; n * long < height; n++) {
    const y = n * long;
    const tones = ['#cda064', '#c2935a', '#d2a76c', '#c69a60'];
    const mid = width / 2;
    parts.push(
      `<rect x="${kerb}" y="${y}" width="${width - 2 * kerb}" height="${long}" fill="${tones[(n * 3) % 4]}"/>`,
    );
    // A section locks into the next one with a round tab.
    for (const x of [mid - 270, mid + 270])
      parts.push(
        `<path d="M${x - 22} ${y}v-26a44 44 0 1 1 44 0v26" fill="${tones[(n * 3) % 4]}" stroke="#6e4a2a" stroke-width="7"/>`,
      );
    parts.push(
      `<path d="M${kerb} ${y}H${mid - 292}M${mid - 248} ${y}H${mid + 248}M${mid + 292} ${y}H${width - kerb}" stroke="#6e4a2a" stroke-width="8"/>`,
    );
    parts.push(
      `<rect x="${mid - 13}" y="${y + 105}" width="26" height="${long - 210}" rx="8" fill="#fff3d6"/>`,
    );
    for (const x of [kerb + 44, width - kerb - 44])
      for (const dy of [40, long - 40])
        parts.push(
          `<circle cx="${x}" cy="${y + dy}" r="10" fill="#8a8f98" stroke="#5a4028" stroke-width="4"/>`,
        );
    for (const x of [0, width - kerb])
      parts.push(
        `<rect x="${x}" y="${y}" width="${kerb}" height="${long / 2}" fill="#f08a24"/>`,
        `<rect x="${x}" y="${y + long / 2}" width="${kerb}" height="${long / 2}" fill="#fbf0d8"/>`,
      );
  }
  for (const x of [kerb, width - kerb])
    parts.push(`<path d="M${x} 0V${height}" stroke="#4a3020" stroke-width="8"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join('')}</svg>`;
}

if (command === 'guides') {
  for (const [name, svg] of [
    ['floor', floorGuide()],
    ['track', trackGuide()],
  ] as const)
    writeFileSync(
      join(outDir, `${name}-guide.png`),
      await sharp(Buffer.from(svg)).png().toBuffer(),
    );
  console.log(outDir);
}

// ----------------------------------------------------------------- paintings

const FLAT =
  'This picture is wrapped onto a 3D surface in a game, so it must be perfectly flat and seen straight from above, with no perspective, no vignette, no dark or faded borders, no shadows of things outside the picture and no light falling from one side: the light is even all over. Paint right up to all four edges. No people, toys, tools, vehicles, text, letters, numbers, logos or watermarks.';
const STYLE =
  'Art style: a polished hand-painted 2D game illustration, like the scenery of a modern hand-drawn arcade racer: confident painted shapes, rich colours, believable materials with grain, wear and small imperfections, soft painted light and shade, sharp fine detail at the full resolution of this picture. NOT pixel art, NOT flat vector shapes, NOT smooth plastic, NOT a 3D render, no photorealism.';

const PAINTINGS = {
  floor: {
    size: { width: 1920, height: 1920 },
    prompt: [
      "@Image1 is a plain template of an old workshop's wooden floor seen from exactly above: eight and more rows of long floorboards lying side by side, each board a little lighter or darker than its neighbours, with dark joints and screws at the ends of the boards.",
      'Repaint the template as finished art: the worn floor of a cosy toy workshop at night. Dark reddish-brown oak boards with fine long grain, a few knots, rubbed lighter tracks along the middle of the boards, small scratches and dents, thin dark gaps between the boards, small brass screws, here and there a tiny old speck of blue or orange paint.',
      'Every board, every joint and every screw stays exactly where it is and as large as it is, and the joints stay perfectly straight and level. All boards stay about equally dark. No large stains, nothing lying on the floor.',
      FLAT,
      STYLE,
    ].join('\n\n'),
  },
  track: {
    size: { width: 1354, height: 3318 },
    prompt: [
      '@Image1 is a plain template of a toy race track seen from exactly above, a long strip: wooden sections that lock into each other with two round tabs like pieces of a jigsaw or a wooden toy railway, a dashed line down the middle, a small steel screw near each corner of a section, and a border of painted blocks in two alternating colours down each edge.',
      'Repaint the template as finished art: a big, well-loved wooden toy track built by hand in a workshop. The sections are pale honey-coloured birch plywood with fine grain running along the track, each a little different, with softly rounded edges, small dents and faint grey wheel marks running along the track. The dashes are cream paint, slightly worn. The border blocks are wood painted bright orange and cream, chipped at the corners. The screws are small and steel.',
      'The track runs perfectly straight from the top edge to the bottom edge, with the same width and the same brightness all the way down. Every joint, round tab, dash, screw and border block stays exactly where it is and as large as it is.',
      FLAT,
      STYLE,
    ].join('\n\n'),
  },
} as const;

const free = (name: string) => {
  let n = 1;
  while (existsSync(join(outDir, `${name}-${n}.png`))) n++;
  return n;
};

if (command === 'paint') {
  const name = what as 'robot' | keyof typeof PAINTINGS;
  const board = racerBoard('kart', 'player');
  const said = racerPrompt(
    'kart',
    board,
    {
      who: 'a small friendly robot',
      outfit:
        'a round cream-white helmet head with an orange disc on each side, cream-white body panels, orange shoulder and forearm plates, a square orange pack with a dark grille on the back, dark steel joints at the neck, waist and elbows, dark steel hands',
      vehicle:
        'a bare, hand-built test kart: glossy blue sheet-metal side pods with one cream stripe, an orange rear bumper bar, a small brushed-steel engine with cooling fins, two short round steel pipes, a low blue seat back with orange padding, fat black tyres with orange wheel rims',
      colour: '#f2a03c',
    },
    'green',
    true,
  );
  const robot = said
    .replace(
      /@Image2 shows the person: front, side and back\./,
      '@Image2 shows the robot that drives it: front, side and back.',
    )
    .replace(
      /the person of @Image2, seen from behind: the same skin, build, hair and hairstyle, and the same clothes:/,
      'the robot of @Image2, seen from behind:',
    )
    .replace(
      /Give the person a natural adult neck[^.]*\./,
      'The driver is a robot of metal and enamel, never a human: a smooth cream helmet head with no hair, a short dark mechanical neck, hard body panels with seams, never cloth or skin.',
    );
  const { prompt, size, pictures } =
    name === 'robot'
      ? {
          prompt: robot,
          size: boardSize(board),
          pictures: [
            await boardPicture('kart', 'player', 'green'),
            await sharp(workshop('robot-a-1.png')).png().toBuffer(),
          ],
        }
      : { ...PAINTINGS[name], pictures: [readFileSync(join(outDir, `${name}-guide.png`))] };
  const first = free(name);
  writeFileSync(join(outDir, `${name}-${first}.txt`), `${prompt}\n`);
  await Promise.all(
    Array.from({ length: Number(tries ?? 1) }, async (_, n) => {
      const file = join(outDir, `${name}-${first + n}.png`);
      writeFileSync(file, await paint({ name, prompt, ...size, pictures }));
      console.log(file);
    }),
  );
}

// ------------------------------------------------------------------- packing

/** A painting laid out without its last `fade` pixels, which melt into its first
 * ones: it repeats without a seam, across or down. */
async function looped(
  picture: Buffer,
  { from, keep, fade, down }: { from: number; keep: number; fade: number; down: boolean },
): Promise<Buffer> {
  const { width: w, height: h } = await sharp(picture).metadata();
  const area = (at: number, long: number) =>
    down
      ? { left: 0, top: at, width: w!, height: long }
      : { left: at, top: 0, width: long, height: h! };
  const [wide, tall] = down ? [w!, fade] : [fade, h!];
  const turn = down ? 'x1="0" y1="0" x2="0" y2="1"' : 'x1="0" y1="0" x2="1" y2="0"';
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${tall}"><linearGradient id="g" ${turn}><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
  );
  const over = await sharp(picture)
    .extract(area(from + keep, fade))
    .ensureAlpha()
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toBuffer();
  return sharp(await sharp(picture).extract(area(from, keep)).png().toBuffer())
    .composite([{ input: over, left: 0, top: 0 }])
    .png()
    .toBuffer();
}

if (command === 'pack') {
  const artDir = join(root, 'packages/web/src/test-track/art');
  mkdirSync(artDir, { recursive: true });
  const save = async (name: string, picture: sharp.Sharp, quality = 90) => {
    const file = await picture.webp({ quality, alphaQuality: 95 }).toBuffer();
    writeFileSync(join(artDir, `${name}.webp`), file);
    console.log(`${name}.webp ${Math.round(file.length / 1024)} KB`);
  };

  // The robot, on a sheet of its own that is half as large as five racers'.
  const { views, fits } = await cutRacer(
    readFileSync(join(outDir, 'robot-1.png')),
    'kart',
    'player',
    'green',
  );
  console.log('robot against its models:', fits.map((fit) => Math.round(fit * 100)).join(' '));
  const { webp, sheet, wheels } = await packRacers('kart', [{ body: 'player', views }]);
  const side = sheet.size[0] / 2;
  await save('robot', sharp(webp).resize(side, side, { kernel: 'lanczos3' }), 94);
  // Numbers, not a picture: never blurred, never lossy.
  writeFileSync(
    join(artDir, 'robot-wheels.webp'),
    await sharp(wheels!)
      .resize(side / 2, side / 2, { kernel: 'nearest' })
      .webp({ lossless: true, effort: 6 })
      .toBuffer(),
  );
  const half = {
    ...sheet,
    size: [side, side],
    racers: sheet.racers.map((racer) => ({
      ...racer,
      blocks: racer.blocks.map((block) => ({
        ...block,
        cuts: block.cuts!.map(([x, y, w, h, ...box]) => [x / 2, y / 2, w / 2, h / 2, ...box]),
      })),
    })),
  };

  // What it drives on, and the floor under that.
  const track = await sharp(join(outDir, 'track-1.png'))
    .resize(TRACK.width, TRACK.height, { fit: 'fill' })
    .png()
    .toBuffer();
  await save(
    'track',
    sharp(
      await looped(track, {
        from: 0,
        keep: TRACK.period,
        fade: TRACK.height - TRACK.period,
        down: true,
      }),
    ).resize(TILE, TILE, { fit: 'fill', kernel: 'lanczos3' }),
  );
  const whole = TILE + 2 * MORE;
  const floor = await sharp(join(outDir, 'floor-1.png')).resize(whole, whole).png().toBuffer();
  // Cut along its joints, where a seam is not seen; the boards run across.
  const rows = await sharp(floor)
    .extract({ left: 0, top: MORE, width: whole, height: TILE })
    .png()
    .toBuffer();
  await save('floor', sharp(await looped(rows, { from: MORE, keep: TILE, fade: 40, down: false })));

  // The workshop all round, under the lamps.
  await save(
    'walls',
    sharp(
      await sharp(workshop('hall-2.png'))
        .extract({ left: 0, top: 0, width: 2496, height: 891 })
        .resize(2048, 512, { fit: 'fill', kernel: 'lanczos3' })
        .png()
        .toBuffer(),
    ).linear(1.38, -4),
  );

  // Its toys, on a sheet laid out like a race's own scenery.
  const CELL = 512;
  const toys = await cutOut(workshop('props-1.png'));
  const [top, second] = await Promise.all([inBand(toys, 0.02, 0.36), inBand(toys, 0.37, 0.67)]);
  const [cog, duck, spring, crate] = top as [Cut, Cut, Cut, Cut];
  const put = async (cut: Cut, cx: number, cy: number) => {
    const k = (CELL - 12) / Math.max(cut.width, cut.height);
    const [w, h] = [Math.round(cut.width * k), Math.round(cut.height * k)];
    return {
      input: await sized(cut, w, h),
      left: cx * CELL + Math.round((CELL - w) / 2),
      top: (cy + 1) * CELL - h - 3,
    };
  };
  const clear = { r: 0, g: 0, b: 0, alpha: 0 };
  const sheetOf = (width: number, height: number, parts: sharp.OverlayOptions[]) =>
    sharp({ create: { width, height, channels: 4, background: clear } }).composite(parts);
  await save(
    'toys',
    sheetOf(4 * CELL, 2 * CELL, [
      await put(duck, 0, 0),
      await put(crate, 1, 0),
      await put(spring, 2, 0),
      await put(second[0]!, 3, 0),
      await put(cog, 3, 1),
      {
        input: readFileSync(join(root, 'packages/generation/racing-guides/shared/soft.webp')),
        left: 2 * CELL,
        top: CELL,
      },
    ]),
  );

  // What signs are built of: the doors' two leaves, and beams and posts of the
  // shelves.
  const doors = await trimmed(await cutOut(workshop('doors-1.png')));
  const shelves = await cutOut(workshop('shelves-1.png'));
  const [beam] = (await inBand(shelves, 0.05, 0.25)) as [Cut];
  const [post] = (await inBand(shelves, 0.53, 1)) as [Cut];
  const parts = {
    doors: [0, 0, 632, 900],
    beam: [0, 916, 1024, Math.round((1024 * beam.height) / beam.width)],
    post: [736, 0, Math.round((480 * post.width) / post.height), 480],
  } as const;
  const cuts = { doors, beam, post };
  await save(
    'signs',
    sheetOf(
      1024,
      1024,
      await Promise.all(
        (Object.keys(parts) as (keyof typeof parts)[]).map(async (name) => {
          const [left, at, w, h] = parts[name];
          return { input: await sized(cuts[name], w, h), left, top: at };
        }),
      ),
    ),
  );
  for (const name of ['bits', 'pad'] as const)
    writeFileSync(join(artDir, `${name}.webp`), sharedPicture(name));
  writeFileSync(join(artDir, 'art.json'), `${JSON.stringify({ sheet: half, signs: parts })}\n`);
}
