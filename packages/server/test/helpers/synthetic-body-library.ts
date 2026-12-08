// A tiny player body library written into a temp folder for tests: blocky
// figures drawn here (no library art is copied), with a magenta-ball head
// anchor so the head step's mock painter has something to paint.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const CANVAS = { width: 40, height: 50, anchorX: 20, baseline: 49 };
type Rgb = [number, number, number];

export interface SyntheticBody {
  id: string;
  name: string;
  keywords: string[];
  /** Empty: a body with no outfit (a plain mannequin when its id says so). */
  outfit: string;
  /** Frames per animation; idle, run and jump are required. */
  animations?: Record<string, number>;
  torso?: Rgb;
}

const DEFAULT_ANIMATIONS = { idle: 1, run: 2, jump: 2 };

function bodyJson(body: SyntheticBody) {
  const animations = body.animations ?? DEFAULT_ANIMATIONS;
  return {
    version: 'body-library-lab-v1',
    id: body.id,
    ok: true,
    standingHeight: 46,
    canvas: CANVAS,
    scales: { 'sheet.png': 1, 'sheet@2x.png': 2 },
    front: { 'sheet-front.png': 1, 'sheet-front@2x.png': 2 },
    facing: 'right',
    meta: {
      madeBy: 'test',
      name: body.name,
      keywords: body.keywords,
      build: 'average build',
      style: ['everyday'],
      ...(body.outfit ? { outfit: { description: body.outfit, model: 'test' } } : {}),
    },
    animations: Object.fromEntries(
      Object.entries(animations).map(([name, count], row) => [
        name,
        {
          row,
          file: `${name}.mp4`,
          frameMs: 100,
          loop: name !== 'jump',
          frames: Array.from({ length: count }, (_, column) => ({
            column,
            sourceFrame: column * 3,
            native: { x: 0, y: 0, scale: 1 },
            head: { x: 20, y: 10 - (name === 'jump' ? column : 0), r: 6 },
            tip: null,
          })),
        },
      ]),
    ),
  };
}

async function layer(body: SyntheticBody, scale: number, front: boolean): Promise<Buffer> {
  const animations = Object.values(body.animations ?? DEFAULT_ANIMATIONS);
  const columns = Math.max(...animations);
  const width = columns * CANVAS.width * scale;
  const height = animations.length * CANVAS.height * scale;
  const data = Buffer.alloc(width * height * 4);
  const fill = (cx: number, cy: number, x0: number, y0: number, x1: number, y1: number, c: Rgb) => {
    for (let y = y0 * scale; y < y1 * scale; y++)
      for (let x = x0 * scale; x < x1 * scale; x++) {
        const p = ((cy + y) * width + cx + x) * 4;
        data[p] = c[0];
        data[p + 1] = c[1];
        data[p + 2] = c[2];
        data[p + 3] = 255;
      }
  };
  animations.forEach((count, row) => {
    for (let column = 0; column < count; column++) {
      const cx = column * CANVAS.width * scale;
      const cy = row * CANVAS.height * scale;
      if (front) {
        fill(cx, cy, 22, 20, 31, 24, [200, 160, 20]);
        continue;
      }
      fill(cx, cy, 18, 15, 22, 18, [70, 70, 80]);
      fill(cx, cy, 13, 18, 27, 36, body.torso ?? [20, 70, 220]);
      fill(cx, cy, 14 + column, 36, 19 + column, 50, [60, 60, 70]);
      fill(cx, cy, 21 - column, 36, 26 - column, 50, [90, 90, 100]);
    }
  });
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

export const COURIER: SyntheticBody = {
  id: 'courier-01',
  name: 'Courier',
  keywords: ['courier', 'ninja', 'rooftop'],
  outfit: 'a dark indigo courier jacket with a yellow sash',
};
export const ASTRONAUT: SyntheticBody = {
  id: 'astronaut-01',
  name: 'Astronaut',
  keywords: ['astronaut', 'space', 'moon'],
  outfit: 'a white space suit with orange trim',
  torso: [230, 230, 235],
};

/** Write `<root>/bodies/<id>/` for each body; returns `root`. */
export async function writeSyntheticLibrary(
  root: string,
  bodies: SyntheticBody[] = [COURIER, ASTRONAUT],
): Promise<string> {
  for (const body of bodies) {
    const dir = join(root, 'bodies', body.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'body.json'), JSON.stringify(bodyJson(body), null, 2));
    for (const scale of [1, 2]) {
      const suffix = scale === 1 ? '' : `@${scale}x`;
      writeFileSync(join(dir, `sheet${suffix}.png`), await layer(body, scale, false));
      writeFileSync(join(dir, `sheet-front${suffix}.png`), await layer(body, scale, true));
    }
  }
  return root;
}
