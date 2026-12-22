// Runs the loading room from a generation's events: loads each finished
// picture and puts it on the belt, and loads the hero for the change. Give it
// every event as it arrives; repeats are ignored. Whether the game can be
// played is the shell's to say (`gameReady`): the events run ahead of a
// cabinet that still has to download it.
import { TANK_SHOWS, type HeroCharacter, type LoadingRoom } from '@sparkade/archetypes';
import type { GenerationFeedEvent } from '@sparkade/shared';
import { roomActions, type RoomAction } from './feed';
import { loadRoomPicture, type RoomPicture } from './pictures';

export interface LoadingRoomFeed {
  /** `past`: these happened before the player came in. Their pieces are in
   * the tank already; only the last few still ride the belt. */
  accept(events: readonly GenerationFeedEvent[], options?: { past?: boolean }): void;
  /** The game can be played: open the door. `finishing`: its later levels are
   * still being made; said again without it once they are done. */
  gameReady(options?: { finishing?: boolean }): void;
  dispose(): void;
}

/** How many of the pieces made before the player came in they still see made. */
const STILL_ON_THE_BELT = 2;
/** A hero whose files did not load is tried again this often, this many times. */
const HERO_RETRY_MS = 3000;
const HERO_TRIES = 4;

type PieceAction = Extract<RoomAction, { type: 'piece' }>;

export function createLoadingRoomFeed(options: {
  room: Pick<LoadingRoom, 'state' | 'showHero'>;
  /** A finished file's address. */
  assetUrl(filename: string): string;
  loadHero(): Promise<HeroCharacter>;
  loadPicture?: typeof loadRoomPicture;
  heroRetryMs?: number;
}): LoadingRoomFeed {
  const { room } = options;
  const loadPicture = options.loadPicture ?? loadRoomPicture;
  const seen = new Set<number>();
  let disposed = false;
  let hero: 'unknown' | 'loading' | 'missing' | 'shown' = 'unknown';

  const showHero = async (): Promise<void> => {
    if (hero === 'loading' || hero === 'shown') return;
    hero = 'loading';
    for (let tries = 1; !disposed; tries++) {
      try {
        const character = await options.loadHero();
        // The sheet may still be decoding: the robot stays until it can be drawn.
        await character.sheet;
        if (disposed) return;
        hero = 'shown';
        room.showHero(character);
        return;
      } catch (cause) {
        // The robot plays on; the game itself reports a hero it cannot load.
        console.warn('[loading-room] the hero could not be shown', cause);
        if (tries >= HERO_TRIES) break;
        await new Promise((resolve) => setTimeout(resolve, options.heroRetryMs ?? HERO_RETRY_MS));
      }
    }
    hero = 'missing';
  };

  const showPiece = (action: PieceAction, stored: boolean): void => {
    const { id, label, look, filename, width, height, size } = action;
    const put = (picture: RoomPicture | null): void => {
      if (disposed) return;
      const piece = { id, label, look, width, height, size, ...picture };
      if (stored) room.state.addStored(piece);
      else room.state.addPiece(piece);
    };
    if (filename && (look === 'sprite' || look === 'picture'))
      loadPicture(options.assetUrl(filename), look).then(put, () => put(null));
    else put(null);
  };

  return {
    accept(events, { past = false } = {}) {
      if (disposed) return;
      const pieces = new Map<string, PieceAction>();
      for (const event of events) {
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        for (const action of roomActions(event)) {
          if (action.type === 'status') room.state.setStatus(action.text);
          else if (action.type === 'game') room.state.setGame(action);
          else if (action.type === 'hero') void showHero();
          else pieces.set(action.id, action);
        }
      }
      const oldest = past ? pieces.size - STILL_ON_THE_BELT : 0;
      [...pieces.values()].forEach((action, index) => {
        if (index >= oldest) showPiece(action, false);
        // The tank shows only so many: the rest need no picture.
        else if (index >= oldest - TANK_SHOWS) showPiece(action, true);
        else room.state.countStored(action.id);
      });
    },
    gameReady(options = {}) {
      if (disposed) return;
      room.state.openDoor(options);
      // The game's files are all in place now, whatever went wrong before.
      if (hero === 'missing') void showHero();
    },
    dispose() {
      disposed = true;
    },
  };
}
