// Loads the hangar's own painted art, which ships with the shell (made by
// scripts/hangar-art.mts). Everything is loaded before the hangar opens; a
// file that will not load rejects, and there is no hangar.
import {
  ARM_PART_NAMES,
  TARGET_KINDS,
  type ArmPartName,
  type HangarArt,
  type RoomPicture,
} from '@sparkade/archetypes';
import { cut, loadPicture, whole } from '../loading-room/pictures';
import art from './art/art.json';
import bayUrl from './art/bay.webp';
import deskUrl from './art/desk.webp';
import partsUrl from './art/parts.webp';
import rangeUrl from './art/range.webp';
import skyUrl from './art/sky.webp';

let loading: Promise<HangarArt> | null = null;

/** The art, loaded once and kept until it is released; a failed load is tried
 * again. */
export function loadHangarArt(): Promise<HangarArt> {
  loading ??= loadAll().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Let the art go. A hangar that is open keeps what it has. */
export function releaseHangarArt(): void {
  loading = null;
}

async function loadAll(): Promise<HangarArt> {
  const [bay, sky, desk, range, parts] = await Promise.all([
    loadPicture(bayUrl, whole),
    loadPicture(skyUrl, whole),
    loadPicture(deskUrl, whole),
    loadPicture(rangeUrl, whole),
    loadPicture(partsUrl, (sheet) => {
      const part = (name: keyof typeof art.parts): RoomPicture => {
        const { x, y, w, h } = art.parts[name];
        return cut(sheet, x, y, w, h);
      };
      return {
        frame: part('frame'),
        arm: Object.fromEntries(
          ARM_PART_NAMES.map((name) => [name, { ...part(name), joint: art.parts[name].joint }]),
        ) as Record<ArmPartName, HangarArt['arm'][ArmPartName]>,
        targets: Object.fromEntries(
          TARGET_KINDS.map((kind) => [kind, part(kind)]),
        ) as HangarArt['targets'],
        trainer: { image: part('roll').image, ...art.roll },
      };
    }),
  ]);
  return { bay, sky, desk: { ...desk, top: art.deskTop }, range, ...parts };
}
