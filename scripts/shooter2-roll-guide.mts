// Shooter V2 lab: a ship's pose sheet, made from the ship itself.
//
//   npx tsx scripts/shooter2-roll-guide.mts --ship <painted ship on green.png>
//       --out <dir> [--hull <share of the wingspan>]
//
// The painted ship (straight from above, nose up) is cut out, made exactly
// symmetrical (its left half mirrored), and given a rough solid shape: a round
// hull, round engine pods, thin wings. That solid is then turned about its
// long axis and drawn from above at nine angles, level to upside down. The
// other half of a roll, and a roll the other way, are these mirrored.
// Writes ship.png (the cut-out), angle-<n>.png and sheet.png (the board an
// image model paints over). No model calls.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { maskGeneratedFighterPose } from '../packages/server/src/assets/fighter-pose';

export const ROLL_ANGLES = [0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180] as const;
/** The board: five poses over four, each in a cell this large. */
export const CELL = { width: 512, height: 768 } as const;
const SHIP_HEIGHT = 570;
const WIDEST = 452;

const arg = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const out = resolve(arg('out')!);
mkdirSync(out, { recursive: true });

const masked = await maskGeneratedFighterPose(await sharp(arg('ship')!).png().toBuffer(), {
  removeGreenSpill: true,
});
const cut = await sharp(masked.data, {
  raw: { width: masked.width, height: masked.height, channels: 4 },
})
  .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 })
  .resize({ height: SHIP_HEIGHT, width: WIDEST, fit: 'inside' })
  .raw()
  .toBuffer({ resolveWithObject: true });

// Mirror the left half over the right.
const half = Math.floor(cut.info.width / 2);
const W = half * 2;
const H = cut.info.height;
const ship = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++)
  for (let x = 0; x < half; x++) {
    const from = (y * cut.info.width + x) * 4;
    cut.data.copy(ship, (y * W + x) * 4, from, from + 4);
    cut.data.copy(ship, (y * W + W - 1 - x) * 4, from, from + 4);
  }
await sharp(ship, { raw: { width: W, height: H, channels: 4 } })
  .png()
  .toFile(join(out, 'ship.png'));
// The outline's own pixels hold a trace of the green, so the solid stops two
// pixels short of them.
const inside = new Uint8Array(W * H);
for (let y = 2; y < H - 2; y++)
  for (let x = 2; x < W - 2; x++) {
    let on = 1;
    for (let dy = -2; dy <= 2 && on; dy++)
      for (let dx = -2; dx <= 2; dx++) if (ship[((y + dy) * W + x + dx) * 4 + 3]! < 200) on = 0;
    inside[y * W + x] = on;
  }
const solid = (x: number, y: number) => inside[y * W + x] === 1;

const hull = Number(arg('hull') ?? 0.075) * W;
// The parts beside the hull, as runs of each row. A run belongs to a pod when
// it is narrow and the narrow runs stack straight down for a good way.
type Run = { y: number; from: number; to: number; pod: boolean };
const runs: Run[] = [];
for (let y = 0; y < H; y++) {
  let from = -1;
  for (let x = 0; x <= half; x++) {
    const on = x < half - hull * 0.9 && solid(x, y);
    if (on && from < 0) from = x;
    if (!on && from >= 0) {
      runs.push({ y, from, to: x, pod: false });
      from = -1;
    }
  }
}
for (const run of runs) {
  const r = (run.to - run.from) / 2;
  if (r > hull * 1.6 || r < hull * 0.35) continue;
  const mid = (run.from + run.to) / 2;
  const stacked = runs.filter(
    (o) =>
      Math.abs(o.y - run.y) < hull * 1.6 &&
      (o.to - o.from) / 2 < hull * 1.6 &&
      Math.abs((o.from + o.to) / 2 - mid) < hull * 0.35,
  ).length;
  run.pod = stacked > hull * 1.7;
}
const podAt = new Map(
  runs
    .filter((r) => r.pod)
    .flatMap((r) =>
      Array.from({ length: r.to - r.from }, (_, i) => [r.y * W + r.from + i, r] as const),
    ),
);

// Every bit of the solid: across, along, up, its colour's place, its facing.
const belly: number[][] = [];
for (let y = 0; y < H; y++) {
  const tones: number[][] = [];
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const light = ship[i]! + ship[i + 1]! + ship[i + 2]!;
    if (ship[i + 3]! > 128 && light > 170)
      tones.push([light, ship[i]!, ship[i + 1]!, ship[i + 2]!]);
  }
  tones.sort((a, b) => a[0]! - b[0]!);
  belly.push(
    (tones[Math.floor(tones.length * 0.45)] ?? belly.at(-1) ?? [0, 120, 90, 50]).slice(-3),
  );
}
for (let pass = 0; pass < 400; pass++)
  for (let y = 1; y < H - 1; y++)
    for (let q = 0; q < 3; q++)
      belly[y]![q] = (belly[y - 1]![q]! + belly[y]![q]! * 2 + belly[y + 1]![q]!) / 4;

// The hull's radius along the ship: up to the first gap beside the centre,
// never wider than the hull, and tapering no faster than a hull does (a row
// where a strut joins the pods is not a wide hull).
const radius = Array.from({ length: H }, (_, y) => {
  let r = 0;
  while (r < half && solid(half - 1 - r, y)) r++;
  return Math.min(hull, r);
});
for (let y = 1; y < H; y++) radius[y] = Math.min(radius[y]!, radius[y - 1]! + 0.5);
for (let y = H - 2; y >= 0; y--) radius[y] = Math.min(radius[y]!, radius[y + 1]! + 0.5);
// Behind its widest point a hull only narrows, and its lines run smoothly:
// any step here would bend the ship's long lines in the rolled frames.
const widest = radius.reduce(
  (best, r, y) => (r >= radius[best]! && y > H * 0.3 && y < H * 0.65 ? y : best),
  Math.floor(H * 0.45),
);
for (let y = widest + 1; y < H; y++) radius[y] = Math.min(radius[y]!, radius[y - 1]!);
for (let pass = 0; pass < 60; pass++)
  for (let y = 1; y < H - 1; y++)
    radius[y] = (radius[y - 1]! + radius[y]! * 2 + radius[y + 1]!) / 4;

const DISTANCE = W * 2.4; // the camera's height over the ship: the raised wing looks larger
function draw(deg: number): Buffer {
  const { width: CW, height: CH } = CELL;
  const picture = Buffer.alloc(CW * CH * 4);
  const near = new Float32Array(CW * CH).fill(-1e9);
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  const top0 = (CH - H) / 2;
  const plot = (
    dx: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    i: number,
    under: boolean,
    row: number,
  ) => {
    const across = dx * c + z * s;
    const up = -dx * s + z * c;
    const scale = DISTANCE / (DISTANCE - up);
    const X = Math.round(CW / 2 + across * scale);
    const Y = Math.round(CH / 2 + (top0 + y - CH / 2) * scale);
    const face = -nx * s + nz * c;
    const lift = Math.max(-1, Math.min(1, up / (W * 0.4)));
    const light = (0.55 + 0.45 * Math.max(0, face)) * (1 + 0.22 * lift) * (under ? 0.8 : 1);
    for (let oy = 0; oy < 2; oy++)
      for (let ox = 0; ox < 2; ox++) {
        const px = X + ox;
        const py = Y + oy;
        if (px < 0 || py < 0 || px >= CW || py >= CH) continue;
        const p = py * CW + px;
        if (up <= near[p]!) continue;
        near[p] = up;
        for (let q = 0; q < 3; q++)
          picture[p * 4 + q] = Math.min(255, (under ? belly[row]![q]! : ship[i + q]!) * light);
        picture[p * 4 + 3] = 255;
      }
  };
  for (let y = 0; y < H; y++) {
    const R = radius[y]!;
    for (let x = 0; x < W; x++) {
      if (!solid(x, y)) continue;
      const i = (y * W + x) * 4;
      const dx = x + 0.5 - half;
      const pod = podAt.get(y * W + Math.min(x, W - 1 - x));
      let r = 0;
      let off = dx;
      if (Math.abs(dx) < R) r = R;
      else if (pod) {
        r = (pod.to - pod.from) / 2;
        off = Math.abs(half - (pod.from + pod.to) / 2 - Math.abs(dx));
      }
      const bulge = r > 0 && Math.abs(off) < r ? Math.sqrt(r * r - off * off) : 0;
      const thick = Math.max(W * 0.011, bulge * 0.9);
      for (let z = -thick; z <= thick; z += 0.9) {
        const round = bulge > W * 0.011;
        const nx = round ? (pod && Math.abs(dx) >= R ? (dx > 0 ? off : -off) : dx) / r : 0;
        const nz = round ? z / (r * 0.9) : z > 0 ? 1 : -1;
        const l = Math.hypot(nx, nz) || 1;
        // A wing's edge is plain dark plating, not its trim stretched thin.
        const wall = !round && Math.abs(z) < thick - 0.9;
        plot(dx, y, z, nx / l, wall ? 0 : nz / l, i, z < 0 || wall, y);
      }
    }
  }
  return picture;
}

const cells: Buffer[] = [];
for (const [n, deg] of ROLL_ANGLES.entries()) {
  const png = await sharp(draw(deg), {
    raw: { width: CELL.width, height: CELL.height, channels: 4 },
  })
    .png()
    .toBuffer();
  await sharp(png).toFile(join(out, `angle-${n}.png`));
  cells.push(png);
}
await sharp({
  create: { width: CELL.width * 5, height: CELL.height * 2, channels: 3, background: '#00ff00' },
})
  .composite(
    cells.map((input, n) => ({
      input,
      left: (n % 5) * CELL.width,
      top: Math.floor(n / 5) * CELL.height,
    })),
  )
  .png()
  .toFile(join(out, 'sheet.png'));
console.log(
  `ship ${W}x${H}, hull radius ${hull.toFixed(0)}, pod rows ${runs.filter((r) => r.pod).length}`,
);
