// The run-time description of a library character: one small manifest plus
// its sheet image. Built from a library body's `body.json` (and a made
// character's `character.json`), or shipped ready-made for the built-in hero.
// The manifest is documented in docs/platformer2-hero-manifest.md; the
// on-disk library format it is read from is in docs/library/player-bodies.md.

export const HERO_ANIMATIONS = [
  'idle',
  'run',
  'jump',
  'attack',
  'shoot',
  'run-shoot',
  'jump-shoot',
] as const;
export type HeroAnimation = (typeof HERO_ANIMATIONS)[number];

/** Every character has these; the others fall back to one of them. */
const REQUIRED: readonly HeroAnimation[] = ['idle', 'run', 'jump'];
const FALLBACK: Record<HeroAnimation, HeroAnimation> = {
  idle: 'idle',
  run: 'run',
  jump: 'jump',
  attack: 'idle',
  shoot: 'idle',
  'run-shoot': 'run',
  'jump-shoot': 'jump',
};

/** A point in a sheet cell at scale 1, in sheet pixels from the cell's top-left. */
export interface HeroPoint {
  x: number;
  y: number;
}

export interface HeroAnimationSpec {
  /** Sheet row; frames run left to right from column 0. */
  row: number;
  frames: number;
  frameMs: number;
  loop: boolean;
  /** Per frame (one entry per frame, in order), the tip of the aiming fist,
   * where a shot leaves from; null for a frame without one. Omitted when no
   * frame has one. */
  fist?: (HeroPoint | null)[];
  /** Run cycles only (run, run-shoot): per frame, where the feet meet the
   * ground, measured from the sheet (see stride.ts). Omitted: measured from
   * the sheet at load when it can be, else unknown. Only captures read it. */
  feet?: HeroFoot[];
}

/** One run frame's feet, in sheet pixels at scale 1 from the cell's top-left. */
export interface HeroFoot {
  /** Middle of the planted (ground-contact) foot's contact patch, as a
   * position like `frame.anchorX`; null when no foot is on the ground. */
  x: number | null;
  /** Row of the lowest opaque pixel, like `frame.baseline` (equal to it when
   * a foot touches the baseline); null for an empty cell. */
  y: number | null;
}

export interface HeroManifest {
  version: 1;
  id: string;
  /** One cell of the sheet at scale 1, in sheet pixels. */
  frame: {
    width: number;
    height: number;
    /** Column of the body's middle: the hitbox centre and the mirror line. */
    anchorX: number;
    /** Row of the lowest foot pixel. */
    baseline: number;
  };
  /** Head-to-feet height of the standing figure at scale 1. */
  standingHeight: number;
  /** Sheet scales available (1 = sheet.png, 2 = sheet@2x.png). */
  scales: number[];
  animations: Partial<Record<HeroAnimation, HeroAnimationSpec>>;
  /** Ground one run cycle (two strides) covers, in sheet pixels at scale 1,
   * measured from the sheet (see stride.ts). Omitted: measured from the sheet
   * at load when it can be, else a default from `standingHeight`. */
  runCycle?: number;
}

/** A manifest with the sheet that goes with it, composited and ready to draw. */
export interface HeroCharacter {
  manifest: HeroManifest;
  /** The sheet at `scale`; may arrive after the game starts. */
  sheet: CanvasImageSource | Promise<CanvasImageSource>;
  scale: number;
}

const fail = (message: string): never => {
  throw new Error(`Hero manifest: ${message}`);
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const positiveInt = (value: unknown, name: string): number =>
  Number.isInteger(value) && (value as number) > 0
    ? (value as number)
    : fail(`${name} must be a positive integer`);
const nonNegative = (value: unknown, name: string): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : fail(`${name} must be a number >= 0`);

/** Check a manifest (from JSON) and return it typed; throws on anything off. */
export function parseHeroManifest(value: unknown): HeroManifest {
  if (!isRecord(value)) return fail('not an object');
  if (value.version !== 1) fail('version must be 1');
  if (typeof value.id !== 'string' || !value.id) fail('id is missing');
  const frame = isRecord(value.frame) ? value.frame : fail('frame is missing');
  const width = positiveInt(frame.width, 'frame.width');
  const height = positiveInt(frame.height, 'frame.height');
  const anchorX = nonNegative(frame.anchorX, 'frame.anchorX');
  const baseline = nonNegative(frame.baseline, 'frame.baseline');
  if (anchorX >= width) fail('frame.anchorX is outside the frame');
  if (baseline >= height) fail('frame.baseline is outside the frame');
  const standingHeight = positiveInt(value.standingHeight, 'standingHeight');
  const scales = Array.isArray(value.scales) ? value.scales : fail('scales is missing');
  if (!scales.length) fail('scales is empty');
  scales.forEach((scale, i) => positiveInt(scale, `scales[${i}]`));
  const animations = isRecord(value.animations) ? value.animations : fail('animations is missing');
  const out: Partial<Record<HeroAnimation, HeroAnimationSpec>> = {};
  for (const [name, raw] of Object.entries(animations)) {
    if (!(HERO_ANIMATIONS as readonly string[]).includes(name)) continue;
    const anim = isRecord(raw) ? raw : fail(`animations.${name} is not an object`);
    const row = anim.row;
    if (!Number.isInteger(row) || (row as number) < 0) fail(`animations.${name}.row is invalid`);
    const frames = positiveInt(anim.frames, `animations.${name}.frames`);
    const fist = parseFist(anim.fist, frames, width, height, `animations.${name}.fist`);
    const feet = parseFeet(anim.feet, frames, width, height, `animations.${name}.feet`);
    out[name as HeroAnimation] = {
      row: row as number,
      frames,
      frameMs: positiveInt(anim.frameMs, `animations.${name}.frameMs`),
      loop: typeof anim.loop === 'boolean' ? anim.loop : fail(`animations.${name}.loop`),
      ...(fist ? { fist } : {}),
      ...(feet ? { feet } : {}),
    };
  }
  for (const name of REQUIRED) if (!out[name]) fail(`animation "${name}" is missing`);
  const runCycle = value.runCycle;
  if (
    runCycle !== undefined &&
    !(typeof runCycle === 'number' && runCycle > 0 && isFinite(runCycle))
  )
    fail('runCycle must be a number > 0');
  return {
    version: 1,
    id: value.id as string,
    frame: { width, height, anchorX, baseline },
    standingHeight,
    scales: [...(scales as number[])].sort((a, b) => a - b),
    animations: out,
    ...(runCycle === undefined ? {} : { runCycle: runCycle as number }),
  };
}

/** Check an animation's optional per-frame fist points: one entry per frame,
 * each null or a point inside the cell. All-null is the same as none. */
function parseFist(
  value: unknown,
  frames: number,
  width: number,
  height: number,
  name: string,
): (HeroPoint | null)[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return fail(`${name} must be an array`);
  if (value.length !== frames) fail(`${name} must have one entry per frame (${frames})`);
  const points = value.map((point, i): HeroPoint | null => {
    if (point === null) return null;
    if (!isRecord(point)) return fail(`${name}[${i}] must be a point or null`);
    const { x, y } = point;
    if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > width)
      fail(`${name}[${i}].x is outside the frame`);
    if (typeof y !== 'number' || !Number.isFinite(y) || y < 0 || y > height)
      fail(`${name}[${i}].y is outside the frame`);
    return { x: x as number, y: y as number };
  });
  return points.some((point) => point !== null) ? points : undefined;
}

/** Check an animation's optional per-frame feet: one entry per frame, each
 * coordinate null or inside the cell. */
function parseFeet(
  value: unknown,
  frames: number,
  width: number,
  height: number,
  name: string,
): HeroFoot[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return fail(`${name} must be an array`);
  if (value.length !== frames) fail(`${name} must have one entry per frame (${frames})`);
  const inside = (v: unknown, max: number, field: string): number | null =>
    v === null
      ? null
      : typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max
        ? v
        : fail(`${field} must be null or inside the frame`);
  return value.map((foot, i) => {
    if (!isRecord(foot)) return fail(`${name}[${i}] must be an object`);
    return {
      x: inside(foot.x, width, `${name}[${i}].x`),
      y: inside(foot.y, height - 1, `${name}[${i}].y`),
    };
  });
}

/** Build a manifest from a library body's `body.json`, and optionally the
 * `character.json` of a character made from it (whose sheet scales limit the
 * scales available). */
export function heroManifestFromBody(body: unknown, character?: unknown): HeroManifest {
  if (!isRecord(body)) return fail('body.json is not an object');
  const canvas = isRecord(body.canvas) ? body.canvas : fail('body.json has no canvas');
  const bodyScales = scaleValues(body.scales);
  const characterScales =
    character === undefined
      ? null
      : isRecord(character)
        ? scaleValues(character.scales)
        : fail('character.json is not an object');
  const animations = isRecord(body.animations)
    ? body.animations
    : fail('body.json has no animations');
  const id =
    typeof body.id === 'string'
      ? isRecord(character) && typeof character.name === 'string'
        ? `${body.id}/${String(character.pipeline ?? '')}/${character.name}`
        : body.id
      : '';
  return parseHeroManifest({
    version: 1,
    id,
    frame: {
      width: canvas.width,
      height: canvas.height,
      anchorX: canvas.anchorX,
      baseline: canvas.baseline,
    },
    standingHeight: body.standingHeight,
    scales: characterScales ? bodyScales.filter((s) => characterScales.includes(s)) : bodyScales,
    animations: Object.fromEntries(
      Object.entries(animations).map(([name, raw]) => {
        const anim = isRecord(raw) ? raw : {};
        const frames: unknown[] = Array.isArray(anim.frames) ? anim.frames : [];
        // Each frame's `tip` (the fist, in the frame's own pixels) becomes `fist`.
        const fist = frames.map((frame) =>
          isRecord(frame) && isRecord(frame.tip) ? frame.tip : null,
        );
        return [
          name,
          {
            row: anim.row,
            frames: frames.length,
            frameMs: typeof anim.frameMs === 'number' ? Math.round(anim.frameMs) : anim.frameMs,
            loop: anim.loop,
            ...(fist.some((tip) => tip !== null) ? { fist } : {}),
          },
        ];
      }),
    ),
  });
}

function scaleValues(value: unknown): number[] {
  return isRecord(value)
    ? Object.values(value).filter((v): v is number => Number.isInteger(v) && (v as number) > 0)
    : [];
}

/** The animation to play for a name, falling back for characters without it. */
export function heroAnimationSpec(
  manifest: HeroManifest,
  name: HeroAnimation,
): { name: HeroAnimation; spec: HeroAnimationSpec } {
  const own = manifest.animations[name];
  if (own) return { name, spec: own };
  const fallback = FALLBACK[name];
  return { name: fallback, spec: manifest.animations[fallback]! };
}

/** The sheet scale whose standing figure is closest to `targetPixels` tall,
 * so the hero keeps the game's own pixel density without resampling. */
export function chooseHeroSheetScale(manifest: HeroManifest, targetPixels: number): number {
  let best = manifest.scales[0]!;
  for (const scale of manifest.scales) {
    const error = Math.abs(Math.log((manifest.standingHeight * scale) / targetPixels));
    const bestError = Math.abs(Math.log((manifest.standingHeight * best) / targetPixels));
    if (error < bestError) best = scale;
  }
  return best;
}

/** Sheet file name for a scale: 1 → `sheet.png`, 2 → `sheet@2x.png`. */
export function heroSheetFile(scale: number, front = false): string {
  return `sheet${front ? '-front' : ''}${scale === 1 ? '' : `@${scale}x`}.png`;
}

/** Layers to composite, bottom first, as paths relative to the body folder.
 * A head-only character draws over the body and under the near arm; a
 * whole-figure character replaces the body. */
export function heroLayerPaths(
  body: unknown,
  scale: number,
  character?: { path: string; json: unknown },
): string[] {
  const front = isRecord(body) && isRecord(body.front) && Object.values(body.front).includes(scale);
  if (!character) return [heroSheetFile(scale), ...(front ? [heroSheetFile(scale, true)] : [])];
  const over = isRecord(character.json) ? character.json.over : undefined;
  const sheet = `characters/${character.path}/${heroSheetFile(scale)}`;
  if (over === 'none') return [sheet];
  if (over !== 'body') return fail(`character.json "over" must be "body" or "none"`);
  return [heroSheetFile(scale), sheet, ...(front ? [heroSheetFile(scale, true)] : [])];
}
