// Asking a painter for a game's pictures: each is checked and cut as it comes,
// asked for again when it cannot be used, and kept in the job's artifact cache
// once it can, so neither a retry nor a cloud job's next pass pays for it or
// cuts it again. What the painted game types share (shooter2-paint.ts,
// hshooter2-paint.ts, fighter2-paint.ts, racing2-paint.ts, adventure2-paint.ts).
import { createHash } from 'node:crypto';
import { UnusablePaintingError } from '../assets/shooter2-raster';
import type { ArtifactCache } from './artifact-cache';

/** One painting to ask for. */
export interface PaintAsk {
  /** Names the call in the ledger and picks the mock provider's stand-in:
   * the game type and what it is, then `-try<n>` when it is asked for again. */
  role: string;
  /** For the build screen. */
  label: string;
  prompt: string;
  width: number;
  height: number;
  /** Painted over. */
  image?: Buffer;
  /** Looked at only: `@Image2` and on in the prompt. */
  references?: readonly Buffer[];
}

export interface PaintKit<World = unknown> {
  world: World;
  /** The version of the wording and of the cutting: another one's results are
   * never taken for this one's. */
  version: string;
  /** What paints, so that another painter's results are never taken for its. */
  model: string;
  /** One paid painting. Throws when there is none. */
  paint(ask: PaintAsk): Promise<Buffer>;
  cache: Pick<ArtifactCache, 'getOrCompute'>;
  /** Why a try was not used, for a cloud job's next pass, which would fetch and
   * cut it again to find out. Only this attempt's: another one may ask again. */
  refusals?: Pick<ArtifactCache, 'read' | 'write'>;
  /** The player's photo, for a game whose player is seen. */
  photo?: Buffer;
  /** Asks a text model about a picture (JPEG); null when it has no answer. */
  look?(ask: {
    system: string;
    user: string;
    jsonSchema: Record<string, unknown>;
    image: Buffer;
  }): Promise<unknown>;
  /** This is a pass of a cloud job: a painting is there at once, or its error
   * says that it is not there in this pass. */
  inPasses?: boolean;
  /** Rethrows what must end the branch: a cloud step still to be answered, a
   * canceled job, a refused key. */
  rethrow(error: unknown): void;
  /** Something the player may read on the build screen. */
  note(message: string): void;
  /** A painting that was not used, and why. */
  refused?(ask: PaintAsk, painting: Buffer, reason: string): void;
}

/** The most often a picture is asked for: those the game cannot do without,
 * and the others. */
export const TRIES = { needed: 3, other: 2 } as const;

export const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

/** Everything a painting is asked for with. */
const askKey = (kit: PaintKit, ask: PaintAsk): string =>
  JSON.stringify([
    kit.version,
    kit.model,
    ask.role,
    ask.width,
    ask.height,
    sha256(ask.prompt),
    ...[ask.image, ...(ask.references ?? [])].map((picture) => (picture ? sha256(picture) : '')),
  ]);

/** One try at a painting, as `cut` left it; null when there is none, or it
 * cannot be used, which `refused` hears the reason of. */
async function tried<T>(
  kit: PaintKit,
  ask: PaintAsk,
  cut: (painting: Buffer) => Promise<T>,
  refused: (reason: string) => void = () => {},
): Promise<T | null> {
  const key = askKey(kit, ask);
  const before = kit.refusals?.read<string>(key);
  if (before !== undefined) {
    refused(before);
    return null;
  }
  let painting: Buffer;
  try {
    painting = await kit.paint(ask);
  } catch (error) {
    kit.rethrow(error);
    return null;
  }
  try {
    return await cut(painting);
  } catch (error) {
    kit.rethrow(error);
    if (!(error instanceof UnusablePaintingError)) throw error;
    kit.refused?.(ask, painting, error.message);
    kit.refusals?.write(key, error.message);
    refused(error.message);
    return null;
  }
}

/** One try, kept when it can be used: for a picture chosen from several. */
export const oneTry = <T>(
  kit: PaintKit,
  ask: PaintAsk,
  cut: (painting: Buffer) => Promise<T>,
): Promise<T | null> => kit.cache.getOrCompute(askKey(kit, ask), () => tried(kit, ask, cut));

/** A painting that passed its checks, as `cut` left it; null when no try did.
 * `atLast` cuts the last try: for checks that are worth another painting, but
 * not worth going without. */
export async function painted<T>(
  kit: PaintKit,
  ask: PaintAsk,
  tries: number,
  cut: (painting: Buffer) => Promise<T>,
  atLast = cut,
): Promise<T | null> {
  return kit.cache.getOrCompute<T | null>(askKey(kit, ask), async () => {
    for (let n = 1; n <= tries; n++) {
      const again = n === 1 ? ask : { ...ask, role: `${ask.role}-try${n}` };
      const made = await tried(kit, again, n === tries ? atLast : cut, (reason) =>
        kit.note(`${ask.label}: ${reason}${n < tries ? '; painting it again' : ''}`),
      );
      if (made !== null) return made;
    }
    return null;
  });
}

export async function needed<T>(
  kit: PaintKit,
  ask: PaintAsk,
  cut: (painting: Buffer) => Promise<T>,
  atLast = cut,
): Promise<T> {
  const made = await painted(kit, ask, TRIES.needed, cut, atLast);
  if (made === null) throw new UnusablePaintingError(`${ask.label} could not be painted`);
  return made;
}

/** The plain drawn one when the painter's cannot be used; `cutPlain` where that,
 * and `atLast` where the last try, is cut in another way. */
export async function orPlain<T>(
  kit: PaintKit,
  ask: PaintAsk,
  cut: (painting: Buffer) => Promise<T>,
  plain: () => Promise<Buffer>,
  cutPlain = cut,
  atLast = cut,
): Promise<T> {
  const made = await painted(kit, ask, TRIES.other, cut, atLast);
  if (made !== null) return made;
  kit.note(`${ask.label}: drawn plainly instead`);
  return cutPlain(await plain());
}

/** `make`'s result, kept: a cloud job goes over all of it again in every pass.
 * Carrying a picture along costs that job about a tenth of a second a megabyte,
 * once, and drawing even a plain template costs it more than that every time.
 * `from` is what it is made of, with whatever `what` says. */
export const kept = <T>(
  kit: PaintKit,
  what: string,
  from: readonly Buffer[],
  make: () => Promise<T>,
) => kit.cache.getOrCompute(JSON.stringify([kit.version, what, ...from.map(sha256)]), make);

/** Told how far a picture has come that is painted strip by strip, for a game
 * that is played before the last one is there. */
export type ShowSoFar<T> = (soFar: T) => Promise<void>;

/** Shows what there is of a picture already while `paint` makes a better one;
 * in a cloud job's pass, when the pass ends on that. */
export async function shownMeanwhile<T>(
  kit: Pick<PaintKit, 'inPasses'>,
  show: (() => Promise<void>) | undefined,
  paint: () => Promise<T>,
): Promise<T> {
  const shown = kit.inPasses ? undefined : show?.();
  shown?.catch(() => {});
  let made: T;
  try {
    made = await paint();
  } catch (error) {
    if (kit.inPasses) await show?.();
    throw error;
  }
  await shown;
  return made;
}

/** Strips painted one over the end of the other, up to `count` of them: fewer
 * when `paint` has none (null). With `show`, what there is of them is shown
 * once there are `least`, and again with each one after that but the last; in a
 * cloud job's pass only as far as they go in it. */
export async function stripByStrip<S>(
  kit: Pick<PaintKit, 'inPasses'>,
  count: number,
  paint: (n: number, last: S | undefined) => Promise<S | null>,
  { least, show }: { least: number; show?: ShowSoFar<readonly S[]> | undefined },
): Promise<S[]> {
  const strips: S[] = [];
  let shown: Promise<void> = Promise.resolve();
  for (let n = 0; n < count; n++) {
    const soFar = [...strips];
    const worthIt = show && n >= least;
    if (worthIt && !kit.inPasses) {
      shown = shown.then(() => show(soFar));
      shown.catch(() => {});
    }
    let strip: S | null;
    try {
      strip = await paint(n, strips.at(-1));
    } catch (error) {
      if (worthIt && kit.inPasses) await show(soFar);
      throw error;
    }
    if (strip === null) break;
    strips.push(strip);
  }
  await shown;
  return strips;
}
