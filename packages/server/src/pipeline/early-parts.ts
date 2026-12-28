// Storing the pictures of a painted game that is played before all of them are
// painted (`shooter2.openEarly`, `hshooter2.openEarly`, `adventure2.openEarly`).
// The file the game reads them by is written as soon as its first level can be
// played, and again with everything that comes after that. Some parts are there
// in a first version for the time being; a better one takes its place together
// with what the file says of it, so that the game never reads the one with the
// other's measures.
import type { GeneratedGameAssetRole } from '@sparkade/shared';
import type { PaintedStore } from './painted-job';
import type { ShowSoFar } from './painting';
import { settleAll } from './parallel';

export interface KeptParts {
  /** Stores a part, one after the other in the order of the calls. `note`
   * tells the game's file of it. `early`: another version of it will follow. */
  keep(
    roles: readonly GeneratedGameAssetRole[],
    files: readonly Buffer[],
    note: () => void,
    how?: { early?: boolean },
  ): Promise<void>;
  /** Waits for all the parts, and throws what stopped one of them. */
  all(parts: readonly Promise<unknown>[]): Promise<void>;
}

/** `file`: what the game reads its pictures by, with the parts noted so far;
 * null while there are too few. In a cloud job's pass (`inPasses`) it is written
 * once, at the end, when everything the pass can have is in: written on the way
 * there it would say less than the pass before it did. */
export function keptParts(
  store: PaintedStore,
  role: GeneratedGameAssetRole,
  file: () => object | null,
  inPasses: boolean,
): KeptParts {
  let last: Promise<void> = Promise.resolve();
  let listed = false;
  const list = async () => {
    const about = file();
    if (!about) return;
    await store([role], [Buffer.from(JSON.stringify(about))]);
    listed = true;
  };
  return {
    keep: (roles, files, note, how) =>
      (last = last.then(async () => {
        note();
        const about = listed ? file() : null;
        if (about)
          return store(
            // Fewer pictures than there may be: the file comes right after them.
            [...roles.slice(0, files.length), role],
            [...files, Buffer.from(JSON.stringify(about))],
            how,
          );
        if (files.length) await store(roles, files, how);
        if (!inPasses) await list();
      })),
    all: async (parts) => {
      try {
        await settleAll(parts);
      } finally {
        if (inPasses) await list();
      }
    },
  };
}

export interface FirstAndWhole {
  /** Some version of it is stored. */
  first: Promise<void>;
  whole: Promise<void>;
}

/** Keeps a first version of a part until the whole one is there. In a cloud
 * job's pass, where whatever has been answered is there at once, only when the
 * whole one is not. `first` may answer null when there is no need for one. */
export function firstThenWhole<T>(
  whole: Promise<T>,
  first: (() => Promise<T | null>) | null,
  keep: (made: T, how?: { early: boolean }) => Promise<void>,
  inPasses: boolean,
): FirstAndWhole {
  let here = false;
  const kept = whole.then((made) => {
    here = true;
    return keep(made);
  });
  if (!first) return { first: kept, whole: kept };
  const early = async (): Promise<void> => {
    if (inPasses) {
      try {
        return await kept;
      } catch {
        // Not in this pass: `whole` says so to whoever waits for all of it.
      }
    }
    const made = await first();
    if (made && !here) await keep(made, { early: true });
    else await kept;
  };
  const some = Promise.any([early(), kept]).catch(() => kept);
  // Without a first version there is still the whole one, which is waited for.
  some.catch(() => {});
  kept.catch(() => {});
  return { first: some, whole: settleAll([some, kept] as const).then(() => {}) };
}

/** Hands what a painter shows of a picture to the job that stores it, which
 * starts listening a moment after the painter starts painting. */
export function handedOver<T>(): { show: ShowSoFar<T>; to(take: ShowSoFar<T>): void } {
  let to!: (take: ShowSoFar<T>) => void;
  const taker = new Promise<ShowSoFar<T>>((resolve) => (to = resolve));
  return { show: async (soFar) => (await taker)(soFar), to };
}
