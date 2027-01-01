// A painted gear that turns while the light on it stays where it is.
//
// Turning the picture would turn its bright and dark edges too. But a gear
// turned by one tooth looks like itself, so a gear turned part of a tooth can
// be mixed from two: one turned on from where it stands, one turned back from
// the next tooth. Their teeth lie on each other, and the light of the two
// averages to where it was painted.

/** Steps in one tooth of turning. */
export const GEAR_FRAMES = 12;
const ACROSS = 4;
/** A tooth's corners reach further out than its flat end. */
const MARGIN = 1.05;

export interface Gear {
  sheet: HTMLCanvasElement;
  teeth: number;
  /** One frame's side on the sheet, and the gear's in it. */
  cell: number;
  size: number;
}

/** The two turns a frame is mixed from, in teeth, and how much of each. */
export function gearMix(frame: number): readonly { turn: number; weight: number }[] {
  const part = frame / GEAR_FRAMES;
  return [
    { turn: part, weight: 1 - part },
    { turn: part - 1, weight: part },
  ];
}

/** The frame nearest to an angle, and the rest of the turn (radians): under
 * two degrees for eight teeth, too little to see the light move. */
export function gearFrameAt(angle: number, teeth: number): { frame: number; rest: number } {
  const step = (Math.PI * 2) / teeth / GEAR_FRAMES;
  const nearest = Math.round(angle / step);
  return {
    frame: ((nearest % GEAR_FRAMES) + GEAR_FRAMES) % GEAR_FRAMES,
    rest: angle - nearest * step,
  };
}

/** Make a gear's frames from its one picture: the box `from` of `image`, with
 * evenly spaced teeth around its middle. `size` is the gear's side in a frame. */
export function makeGear(
  image: CanvasImageSource,
  from: { x: number; y: number; w: number; h: number },
  teeth: number,
  size: number,
): Gear {
  const cell = Math.ceil(size * MARGIN);
  const sheet = document.createElement('canvas');
  sheet.width = cell * ACROSS;
  sheet.height = cell * Math.ceil(GEAR_FRAMES / ACROSS);
  const ctx = sheet.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  // The two weights add up to one, in colour and in cover.
  ctx.globalCompositeOperation = 'lighter';
  for (let frame = 0; frame < GEAR_FRAMES; frame++)
    for (const { turn, weight } of gearMix(frame)) {
      if (!weight) continue;
      ctx.save();
      ctx.globalAlpha = weight;
      ctx.translate(((frame % ACROSS) + 0.5) * cell, (Math.floor(frame / ACROSS) + 0.5) * cell);
      ctx.rotate((turn * Math.PI * 2) / teeth);
      ctx.drawImage(image, from.x, from.y, from.w, from.h, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  return { sheet, teeth, cell, size };
}

/** Draw a gear around (x, y), turned to `angle`. */
export function drawGear(
  ctx: CanvasRenderingContext2D,
  gear: Gear,
  x: number,
  y: number,
  size: number,
  angle: number,
): void {
  const { sheet, cell } = gear;
  const { frame, rest } = gearFrameAt(angle, gear.teeth);
  const side = (size * cell) / gear.size;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.translate(x, y);
  ctx.rotate(rest);
  ctx.drawImage(
    sheet,
    (frame % ACROSS) * cell,
    Math.floor(frame / ACROSS) * cell,
    cell,
    cell,
    -side / 2,
    -side / 2,
    side,
    side,
  );
  ctx.restore();
}
