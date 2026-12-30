// Lets the water cover a painted swimmer. A racer is one flat picture a view, so
// the game cannot see which of it is below the water: the models it was painted
// over know how high and how far forward every point of them is
// (racers/swimmer-<body>-<beast>-depths.webp in the racing guides, half the size
// of the board), and the game lays the water over the painting by that
// (racing2/scene.ts).
import { RACING2_DEPTHS } from '@sparkade/shared';
import type { Raster } from './shooter2-raster';

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How high (red) and how far forward (green) each point of a painted view is
 * (raw RGB, of the size of the part asked for). `part` is that part in the
 * view's own pixels, which may reach past it; (dx, dy) is how far the painting
 * lies off its model, and `dots` the pixels in a unit of the model.
 *
 * A painter goes a little past the outline, mostly with fins. There a point is
 * as far forward as the nearest one of the model, and the further down the
 * lower: taken for as high as the model's edge, it stood out of the water in
 * white fangs. */
export function depthsOf(
  model: Raster,
  cell: Cell,
  part: Cell,
  dx: number,
  dy: number,
  dots: number,
): Buffer {
  const { w, h } = part;
  const map = Buffer.alloc(w * h * 3);
  const high = new Float32Array(w * h);
  const known = new Uint8Array(w * h);
  let edge: number[] = [];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const [mx, my] = [part.x + i - dx, part.y + j - dy];
      if (mx < 0 || my < 0 || mx >= cell.w || my >= cell.h) continue;
      const at = (((cell.y + my) >> 1) * model.w + ((cell.x + mx) >> 1)) * 3;
      if (model.data[at + 2]! < 128) continue;
      const q = j * w + i;
      high[q] = map[q * 3] = model.data[at]!;
      map[q * 3 + 1] = model.data[at + 1]!;
      known[q] = 1;
      edge.push(q);
    }
  const down = 255 / ((RACING2_DEPTHS.high - RACING2_DEPTHS.low) * dots);
  while (edge.length) {
    const next: number[] = [];
    for (const q of edge) {
      const i = q % w;
      for (const [to, by] of [
        [i ? q - 1 : -1, 0],
        [i < w - 1 ? q + 1 : -1, 0],
        [q - w, down],
        [q + w, -down],
      ] as const) {
        if (to < 0 || to >= w * h || known[to]) continue;
        known[to] = 1;
        high[to] = high[q]! + by;
        map[to * 3] = Math.max(0, Math.min(255, Math.round(high[to]!)));
        map[to * 3 + 1] = map[q * 3 + 1]!;
        next.push(to);
      }
    }
    edge = next;
  }
  return map;
}
