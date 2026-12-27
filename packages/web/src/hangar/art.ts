// Loads the hangar's own painted art, which ships with the shell (made by
// scripts/hangar-art.mts), for either way a ship is seen. Everything is loaded before the hangar opens; a
// file that will not load rejects, and there is no hangar.
import {
  ARM_PART_NAMES,
  TARGET_KINDS,
  type ArmPartName,
  type HangarArt,
  type RoomPicture,
  type SideHangarArt,
} from '@sparkade/archetypes';
import { cut, loadPicture, whole } from '../loading-room/pictures';
import art from './art/art.json';
import bayUrl from './art/bay.webp';
import deskUrl from './art/desk.webp';
import partsUrl from './art/parts.webp';
import rangeUrl from './art/range.webp';
import sidePartsUrl from './art/side-parts.webp';
import sideRangeUrl from './art/side-range.webp';
import side from './art/side.json';
import skyUrl from './art/sky.webp';

type Cutter = (name: keyof typeof art.parts) => RoomPicture;
/** The part of a sheet that `at` names. */
const cutter =
  (sheet: ImageBitmap): Cutter =>
  (name) => {
    const { x, y, w, h } = art.parts[name];
    return cut(sheet, x, y, w, h);
  };
/** What both hangars have of the sheet: the arm and the practice targets. */
const armAndTargets = (part: Cutter): Pick<HangarArt, 'arm' | 'targets'> => ({
  arm: Object.fromEntries(
    ARM_PART_NAMES.map((name) => [name, { ...part(name), joint: art.parts[name].joint }]),
  ) as Record<ArmPartName, HangarArt['arm'][ArmPartName]>,
  targets: Object.fromEntries(
    TARGET_KINDS.map((kind) => [kind, part(kind)]),
  ) as HangarArt['targets'],
});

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
      const part = cutter(sheet);
      return {
        frame: part('frame'),
        ...armAndTargets(part),
        trainer: { image: part('roll').image, ...art.roll },
      };
    }),
  ]);
  return { bay, sky, desk: { ...desk, top: art.deskTop }, range, ...parts };
}

let loadingSide: Promise<SideHangarArt> | null = null;

/** The same hangar with a frame, a practice ship and a sky seen from the side
 * (scripts/hangar-art.mts, pack-side). */
export function loadSideHangarArt(): Promise<SideHangarArt> {
  loadingSide ??= loadSide().catch((error: unknown) => {
    loadingSide = null;
    throw error;
  });
  return loadingSide;
}

export function releaseSideHangarArt(): void {
  loadingSide = null;
}

async function loadSide(): Promise<SideHangarArt> {
  const [bay, sky, desk, range, shared, own] = await Promise.all([
    loadPicture(bayUrl, whole),
    loadPicture(skyUrl, whole),
    loadPicture(deskUrl, whole),
    loadPicture(sideRangeUrl, whole),
    loadPicture(partsUrl, (sheet) => armAndTargets(cutter(sheet))),
    loadPicture(sidePartsUrl, (sheet) => {
      const part = ({ x, y, w, h }: (typeof side)['frame']) => cut(sheet, x, y, w, h);
      return { frame: part(side.frame), trainer: part(side.trainer) };
    }),
  ]);
  return { bay, sky, desk: { ...desk, top: art.deskTop }, range, ...shared, ...own };
}
