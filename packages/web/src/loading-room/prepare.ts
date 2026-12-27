// Gets a waiting room ready before it is needed. On a Pi 3 its code, art and
// sounds take over a second, which the player would spend looking at a black
// screen; the wizard asks for them as soon as a kind of game is chosen.
import type { RoomKind } from './feed';

/** Each room's code, in a chunk of its own. */
const ROOMS = {
  workshop: () => import('./view'),
  hangar: () => import('../hangar/view'),
  'side-hangar': () => import('../hangar/side-view'),
  gym: () => import('../gym/view'),
  'test-track': () => import('../test-track/view'),
  'test-dungeon': () => import('../test-dungeon/view'),
} as const satisfies Record<RoomKind, () => Promise<unknown>>;
const used = new Set<RoomKind>();

export function importRoom(kind: RoomKind) {
  used.add(kind);
  return ROOMS[kind]();
}

/** Best effort: whatever fails here is tried again when the room opens. */
export function prepareWaitingRoom(kind: RoomKind): void {
  importRoom(kind)
    .then(({ prepareRoom }) => prepareRoom())
    .catch(() => {});
}

/** Let go of what was made ready, once the player is somewhere else. */
export function releaseWaitingRooms(): void {
  for (const kind of used)
    ROOMS[kind]().then(
      ({ releaseRoom }) => releaseRoom(),
      () => {},
    );
  used.clear();
}
