// Runs the hangar from a generation's events: shows each finished picture on
// the right monitor, puts the player's ship in the frame's place as soon as it
// is painted, and lets them fly it once its roll is. Give it every event as it
// arrives; repeats are ignored. Whether the game can be played is the shell's
// to say (`gameReady`): the events run ahead of a cabinet that still has to
// download it.
import type { Hangar, ShooterRollSheet } from '@sparkade/archetypes';
import { ROLL_FRAMES } from '@sparkade/archetypes';
import type { GenerationFeedEvent } from '@sparkade/shared';
import { roomActions } from '../loading-room/feed';
import { loadPicture, loadRoomPicture, whole, type RoomPicture } from '../loading-room/pictures';
import type { RoomFeed } from '../loading-room/stage';

/** A ship whose picture did not load is tried again this often, this many
 * times. */
const RETRY_MS = 3000;
const TRIES = 4;

export type HangarAction =
  | { type: 'status'; text: string }
  | { type: 'game'; title: string; accent: string | null }
  /** The player's ship, alone. */
  | { type: 'ship'; filename: string }
  /** Its nine flight pictures. */
  | { type: 'roll'; filename: string }
  /** Something else that is finished. `filename` is null for a piece that is
   * not a picture. */
  | {
      type: 'news';
      id: string;
      label: string;
      filename: string | null;
      look: 'sprite' | 'picture';
    };

const LABELS: Record<string, string> = {
  shooter2Cast: 'Enemy fleet',
  shooter2Boss1: 'The flagship',
  hshooter2Cast: 'Enemy fleet',
  hshooter2Boss1: 'The flagship',
  storyIntro: 'Opening',
  storyBoss: 'Boss scene',
  storyVictory: 'Victory',
  storyDefeat: 'Defeat',
  generatedPortrait: 'Portrait',
  generatedPortraitDefeat: 'Sad portrait',
  keyArt: 'Cover',
};
/** Cut out on transparency. */
const SPRITE_ROLE = /^h?shooter2Boss/;
/** One sheet of many small pictures: nothing to look at as it is. */
const SHEET_ROLE = /^h?shooter2Cast$/;

/** A level's ground, or a cave's walls and the view through it. */
function placeLabel(role: string): string | null {
  const [, what, level] =
    /^(shooter2Ground|hshooter2Walls|hshooter2Backdrop)(?:Level(\d)|Boss)/.exec(role) ?? [];
  if (!what) return null;
  if (what === 'shooter2Ground') return level ? `Level ${level}` : 'Last battle';
  return `${level ? `Level ${level}` : 'Boss'} ${what === 'hshooter2Walls' ? 'cave' : 'view'}`;
}

/** What one event means for the hangar, in order; often nothing. */
export function hangarActions(event: GenerationFeedEvent): HangarAction[] {
  const role = String(event.payload?.role ?? '');
  const filename = String(event.payload?.filename ?? '');
  if (event.kind === 'asset' && filename) {
    if (role === 'shooter2Ship' || role === 'hshooter2Ship') return [{ type: 'ship', filename }];
    if (role === 'shooter2Roll') return [{ type: 'roll', filename }];
  }
  return roomActions(event).flatMap((action): HangarAction[] => {
    if (action.type === 'status' || action.type === 'game') return [action];
    if (action.type !== 'piece') return [];
    // The tracks are finished together: they are one piece of news.
    if (action.look === 'record')
      return [{ type: 'news', id: 'music', label: 'The music', filename: null, look: 'picture' }];
    return [
      {
        type: 'news',
        id: action.id,
        label: placeLabel(role) ?? LABELS[role] ?? action.label,
        filename: SHEET_ROLE.test(role) ? null : action.filename,
        look: SPRITE_ROLE.test(role) ? 'sprite' : 'picture',
      },
    ];
  });
}

export function createHangarFeed(options: {
  room: Pick<Hangar, 'state' | 'showShip' | 'flyShip'>;
  /** A finished file's address. */
  assetUrl(filename: string): string;
  /** For tests: pictures without a browser. */
  loadNews?: typeof loadRoomPicture;
  loadShip?: (url: string) => Promise<{ image: CanvasImageSource; width: number; height: number }>;
  retryMs?: number;
}): RoomFeed {
  const { room, assetUrl } = options;
  const loadNews = options.loadNews ?? loadRoomPicture;
  const loadShip = options.loadShip ?? ((url: string) => loadPicture(url, whole));
  const seen = new Set<number>();
  /** When each try at making this game began, by the server's clock. */
  const began = new Map<number, number>();
  let disposed = false;
  /** The ship and its roll: asked for once each, by file name. */
  const files = new Map<string, { state: 'loading' | 'missing' | 'shown'; again(): void }>();

  const show = (
    filename: string,
    use: (picture: { image: CanvasImageSource; width: number; height: number }) => void,
  ): void => {
    if (files.has(filename)) return;
    const load = async (): Promise<void> => {
      entry.state = 'loading';
      for (let tries = 1; !disposed; tries++) {
        try {
          const picture = await loadShip(assetUrl(filename));
          if (disposed) return;
          use(picture);
          entry.state = 'shown';
          return;
        } catch (cause) {
          // The frame stays, and the practice ship: the game itself reports
          // art it cannot load.
          console.warn(`[hangar] ${filename} could not be shown`, cause);
          if (tries >= TRIES) break;
          await new Promise((resolve) => setTimeout(resolve, options.retryMs ?? RETRY_MS));
        }
      }
      entry.state = 'missing';
    };
    const entry = { state: 'loading' as 'loading' | 'missing' | 'shown', again: () => void load() };
    files.set(filename, entry);
    void load();
  };

  const addNews = (action: Extract<HangarAction, { type: 'news' }>, past: boolean): void => {
    const { id, label, filename, look } = action;
    const put = (picture: RoomPicture | null): void => {
      if (disposed) return;
      const { width = 1, height = 1 } = picture ?? {};
      room.state.addNews({ id, label, picture: picture?.picture ?? null, width, height }, past);
    };
    if (filename) loadNews(assetUrl(filename), look).then(put, () => put(null));
    else put(null);
  };

  return {
    accept(events, { past = false } = {}) {
      if (disposed) return;
      for (const event of events) {
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        const at = Date.parse(event.at);
        if (!began.has(event.attempt)) began.set(event.attempt, at);
        room.state.setBuildTime((at - began.get(event.attempt)!) / 1000);
        for (const action of hangarActions(event)) {
          if (action.type === 'status') room.state.setStatus(action.text);
          else if (action.type === 'game') room.state.setGame(action);
          else if (action.type === 'ship') show(action.filename, room.showShip);
          else if (action.type === 'roll')
            show(action.filename, ({ image, width, height }) =>
              room.flyShip(rollSheet(image, width, height)),
            );
          else addNews(action, past);
        }
      }
    },
    gameReady(ready = {}) {
      if (disposed) return;
      room.state.openDoors(ready);
      // The game's files are all in place now, whatever went wrong before.
      for (const file of files.values()) if (file.state === 'missing') file.again();
    },
    dispose() {
      disposed = true;
    },
  };
}

/** The roll as it is stored: its frames in one row, with nothing between. */
const rollSheet = (image: CanvasImageSource, width: number, height: number): ShooterRollSheet => ({
  image,
  frameWidth: width / ROLL_FRAMES,
  frameHeight: height,
});
