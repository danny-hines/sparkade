// The menu's own painted pictures, which ship with the shell: the machine,
// the button, the robot, and how each waiting room looks as it opens.
import type { ArchetypeId } from '@sparkade/shared';
import type { RoomKind } from '../loading-room/feed';
import { decode, loadPicture, whole } from '../loading-room/pictures';
import at from './art/art.json';
import machineUrl from './art/machine.webp';
import partsUrl from './art/parts.webp';
import plateUrl from './art/plate.webp';
import gymUrl from './art/room-gym.webp';
import hangarUrl from './art/room-hangar.webp';
import sideHangarUrl from './art/room-side-hangar.webp';
import testDungeonUrl from './art/room-test-dungeon.webp';
import testTrackUrl from './art/room-test-track.webp';
import workshopUrl from './art/room-workshop.webp';
import typesUrl from './art/types.webp';

export const PARTS = at;
export type PartName = keyof typeof at;

export interface MenuArt {
  machine: HTMLCanvasElement;
  parts: HTMLCanvasElement;
  plate: HTMLCanvasElement;
  types: HTMLCanvasElement;
}

/** Where each kind of game is on the types sheet. */
export const TYPE_ORDER: readonly ArchetypeId[] = [
  'platformer',
  'fighter',
  'shooter',
  'hshooter',
  'adventure',
  'racing',
];

const canvas = (url: string) => loadPicture(url, (picture) => whole(picture).image);

let loading: Promise<MenuArt> | null = null;

/** Loaded once and kept: the menu is where the cabinet always comes back to. */
export function loadMenuArt(): Promise<MenuArt> {
  loading ??= Promise.all([
    canvas(machineUrl),
    canvas(partsUrl),
    canvas(plateUrl),
    canvas(typesUrl),
    // The machine's words are drawn with it.
    document.fonts.load("16px 'Press Start 2P'"),
  ])
    .then(([machine, parts, plate, types]) => ({ machine, parts, plate, types }))
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

const ROOMS: Record<RoomKind, string> = {
  workshop: workshopUrl,
  hangar: hangarUrl,
  'side-hangar': sideHangarUrl,
  gym: gymUrl,
  'test-track': testTrackUrl,
  'test-dungeon': testDungeonUrl,
};
const stills = new Map<RoomKind, Promise<ImageBitmap>>();

/** How a waiting room looks as it opens, over the whole screen. */
export function roomStill(kind: RoomKind): Promise<ImageBitmap> {
  let still = stills.get(kind);
  if (!still) {
    still = decode(ROOMS[kind]);
    stills.set(kind, still);
    still.catch(() => stills.delete(kind));
  }
  return still;
}

/** Let the rooms' pictures go once the player is in one. */
export function forgetRoomStills(): void {
  for (const still of stills.values())
    still.then(
      (picture) => picture.close(),
      () => {},
    );
  stills.clear();
}
