// Browser-side loading of a hero sheet. A made character has layers (body,
// head, near arm); they are composited once here, so play draws one image.
// Compositing only draws; it never reads pixels back. Every layer is checked
// against the manifest (by its width and height only) before it is used, and
// a hero that cannot be loaded falls back to the built-in hero, so a bad sheet
// never plays as a blank hero.
import { BUILTIN_HERO_MANIFEST, BUILTIN_HERO_SHEET } from './builtin-hero.generated';
import type { HeroCharacter, HeroManifest } from './manifest';

interface Size {
  width: number;
  height: number;
}

/** How a sheet source is named in messages: its path, or a short stand-in for
 * an inline data URL. */
function sheetLabel(src: string): string {
  return src.startsWith('data:') ? '(inline data URL)' : src;
}

const reason = (cause: unknown): string =>
  cause instanceof Error ? cause.message || cause.name : String(cause);

/** Load and decode one sheet image; a missing or undecodable file fails with
 * a message that names it. */
export function loadHeroImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  // The website stores a game's pictures on another host: without this the
  // browser would not let the hero's stride be measured.
  image.crossOrigin = 'anonymous';
  image.src = src;
  return image.decode().then(
    () => image,
    (cause: unknown) => {
      throw new Error(`Hero sheet ${sheetLabel(src)} could not be loaded: ${reason(cause)}`);
    },
  );
}

/** The sheet size a manifest needs at `scale`: as many columns as its longest
 * animation has frames, and every row up to its highest. */
export function heroSheetSizeNeeded(manifest: HeroManifest, scale: number): Size {
  let columns = 0;
  let rows = 0;
  for (const spec of Object.values(manifest.animations)) {
    if (!spec) continue;
    columns = Math.max(columns, spec.frames);
    rows = Math.max(rows, spec.row + 1);
  }
  return {
    width: columns * manifest.frame.width * scale,
    height: rows * manifest.frame.height * scale,
  };
}

function sizeOf(source: CanvasImageSource): Size {
  const { width, height } = source as unknown as { width: unknown; height: unknown };
  return {
    width: typeof width === 'number' ? width : 0,
    height: typeof height === 'number' ? height : 0,
  };
}

/** Throw unless `sheet` is at least the size the manifest needs at `scale`.
 * Reads width and height only, never pixels. */
export function checkHeroSheetSize(
  sheet: CanvasImageSource,
  manifest: HeroManifest,
  scale: number,
  label = 'sheet',
): void {
  const actual = sizeOf(sheet);
  const needed = heroSheetSizeNeeded(manifest, scale);
  if (actual.width >= needed.width && actual.height >= needed.height) return;
  throw new Error(
    `Hero sheet ${label} is ${actual.width}x${actual.height} but hero ${manifest.id} at scale ` +
      `${scale} needs at least ${needed.width}x${needed.height}`,
  );
}

/** Draw the layers, bottom first, into one canvas the size of the first. */
export function compositeHeroLayers(layers: readonly CanvasImageSource[]): CanvasImageSource {
  if (!layers.length) throw new Error('Hero sheet: no layers to composite');
  if (layers.length === 1) return layers[0]!;
  const first = sizeOf(layers[0]!);
  const canvas = document.createElement('canvas');
  canvas.width = first.width;
  canvas.height = first.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Hero sheet: no 2D canvas to composite the layers on');
  for (const layer of layers) ctx.drawImage(layer, 0, 0);
  return canvas;
}

/** Load the layers and composite them. With `expect`, every layer is checked
 * against the manifest first, so a short layer fails with its own name. */
export async function loadHeroSheet(
  sources: readonly string[],
  expect?: { manifest: HeroManifest; scale: number },
): Promise<CanvasImageSource> {
  if (!sources.length) throw new Error('Hero sheet: no layer files given');
  const layers = await Promise.all(sources.map(loadHeroImage));
  if (expect)
    layers.forEach((layer, i) =>
      checkHeroSheetSize(layer, expect.manifest, expect.scale, sheetLabel(sources[i]!)),
    );
  const sheet = compositeHeroLayers(layers);
  if (expect) checkHeroSheetSize(sheet, expect.manifest, expect.scale, 'composite');
  return sheet;
}

/** The built-in hero with its sheet loaded and checked. */
export async function loadBuiltinHero(): Promise<HeroCharacter> {
  const sheet = await loadHeroImage(BUILTIN_HERO_SHEET);
  checkHeroSheetSize(sheet, BUILTIN_HERO_MANIFEST, 1, 'built-in');
  return { manifest: BUILTIN_HERO_MANIFEST, sheet, scale: 1 };
}

export interface HeroLoadResult {
  hero: HeroCharacter;
  /** Why the requested hero was replaced by the fallback; null when it loaded. */
  error: Error | null;
}

/** Report through the page's error reporting (the console, and a page-error
 * event a test harness can see), falling back to the console alone. */
function reportHeroError(error: Error): void {
  const report = (globalThis as { reportError?: (error: unknown) => void }).reportError;
  if (typeof report === 'function') report(error);
  else console.error(error);
}

/** Load a hero, falling back to the built-in hero (and reporting why) when it
 * fails, so a missing or malformed sheet or manifest never leaves the game
 * with a blank hero. Throws only if the fallback fails too. */
export async function loadHeroOrBuiltin(
  load: () => Promise<HeroCharacter>,
  options: {
    fallback?: () => Promise<HeroCharacter>;
    report?: (error: Error) => void;
  } = {},
): Promise<HeroLoadResult> {
  try {
    const hero = await load();
    return { hero: { ...hero, sheet: await hero.sheet }, error: null };
  } catch (cause) {
    const error =
      cause instanceof Error ? cause : new Error(`Hero could not be loaded: ${reason(cause)}`);
    const fallen = new Error(`${error.message} (playing the built-in hero instead)`);
    (options.report ?? reportHeroError)(fallen);
    const hero = await (options.fallback ?? loadBuiltinHero)();
    return { hero: { ...hero, sheet: await hero.sheet }, error };
  }
}
