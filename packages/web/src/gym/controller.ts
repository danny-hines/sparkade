// Runs the gym from a generation's events: fills in the fight card as each
// rival and arena is painted, and gives the player their own fighter as soon as
// there is a first one. Give it every event as it arrives; repeats are ignored.
// Whether the game can be played is the shell's to say (`gameReady`): the
// events run ahead of a cabinet that still has to download it.
import {
  GYM_GATE,
  SLOT_ARENA,
  type CardSlot,
  type Gym,
  type GymNews,
  type PaintedFighter,
} from '@sparkade/archetypes';
import {
  FIGHTER2_ARENA_ROLES,
  FIGHTER2_ART_ROLE,
  FIGHTER2_SHEET_ROLES,
  sheetList,
  type Fighter2Art,
  type Fighter2ArtManifest,
  type Fighter2Slot,
  type GenerationFeedEvent,
} from '@sparkade/shared';
import { roomActions } from '../loading-room/feed';
import { loadRoomPicture, type RoomPicture } from '../loading-room/pictures';
import type { RoomFeed } from '../loading-room/stage';
import { inTurn, paintedFighter, sheetCanvas } from './art';

/** A file that did not load is tried again this often, this many times. */
const RETRY_MS = 3000;
const TRIES = 4;

const SLOTS: Record<Fighter2Slot, CardSlot> = {
  player: 'you',
  opponent1: 'bout1',
  opponent2: 'bout2',
  opponent3: 'bout3',
  boss: 'boss',
};
const byRole = <K extends string>(roles: Readonly<Record<K, string>>, role: string): K | null =>
  (Object.keys(roles) as K[]).find((key) => roles[key] === role) ?? null;

export type GymAction =
  | { type: 'status'; text: string }
  | { type: 'game'; title: string; accent: string | null }
  /** Who is in the tournament, bout by bout. */
  | { type: 'names'; names: Partial<Record<CardSlot, string>> }
  /** A fighter's sheet; the player's may come twice. */
  | { type: 'sheet'; slot: Fighter2Slot; filename: string }
  | { type: 'arena'; slot: CardSlot; filename: string }
  /** The one list of all the art. */
  | { type: 'list'; filename: string }
  /** Something else that is finished. `filename` is null for a piece that is
   * not a picture. */
  | { type: 'news'; id: string; label: string; filename: string | null };

/** "Bout 2: Desmond Ash", "Boss: Master Manto": the design names each bout. */
function bouts(levels: unknown): Partial<Record<CardSlot, string>> {
  const names: Partial<Record<CardSlot, string>> = {};
  if (!Array.isArray(levels)) return names;
  const slots: CardSlot[] = ['bout1', 'bout2', 'bout3'];
  for (const level of levels) {
    if (typeof level !== 'string') continue;
    const [, kind, name] = /^\s*([^:]*?)\s*:\s*(.+?)\s*$/.exec(level) ?? [null, '', level.trim()];
    if (!name) continue;
    const slot = /boss|final/i.test(kind!) ? 'boss' : slots.shift();
    if (slot) names[slot] = name;
  }
  return names;
}

/** What one event means for the gym, in order; often nothing. */
export function gymActions(event: GenerationFeedEvent): GymAction[] {
  const role = String(event.payload?.role ?? '');
  const filename = String(event.payload?.filename ?? '');
  if (event.kind === 'asset' && filename) {
    const slot = byRole(FIGHTER2_SHEET_ROLES, role);
    if (slot) return [{ type: 'sheet', slot, filename }];
    const place = byRole(FIGHTER2_ARENA_ROLES, role);
    if (place)
      return [
        {
          type: 'arena',
          slot: place === 'boss' ? 'boss' : (`bout${place.slice(-1)}` as CardSlot),
          filename,
        },
      ];
    if (role === FIGHTER2_ART_ROLE) return [{ type: 'list', filename }];
  }
  return roomActions(event).flatMap((action): GymAction[] => {
    if (action.type === 'status') return [action];
    if (action.type === 'game')
      return [action, { type: 'names', names: bouts(event.payload?.levelNames) }];
    if (action.type !== 'piece' || action.look === 'plan') return [];
    // The tracks are finished together: they are one piece of news.
    if (action.look === 'record')
      return [{ type: 'news', id: 'music', label: 'The music is ready', filename: null }];
    return [{ type: 'news', id: action.id, label: action.label, filename: action.filename }];
  });
}

/** What the gym needs of files, for tests without a browser. */
export interface GymFiles {
  /** A fighter's sheet: itself, if it is wanted whole, its face, and the list
   * it carries. */
  sheet(
    url: string,
    whole: boolean,
    list: Fighter2Art | null,
  ): Promise<{ fighter: PaintedFighter | null; face: CanvasImageSource | null }>;
  /** An arena, as it is on the card and, for the first, through the gate. */
  arena(
    url: string,
    first: boolean,
  ): Promise<{ card: CanvasImageSource; gate: CanvasImageSource | null }>;
  list(url: string): Promise<Fighter2ArtManifest>;
  picture(url: string): Promise<RoomPicture>;
}

export function createGymFeed(options: {
  room: Pick<Gym, 'state' | 'showFighter' | 'showArena'>;
  /** A finished file's address. */
  assetUrl(filename: string): string;
  files?: GymFiles;
  retryMs?: number;
}): RoomFeed {
  const { room, assetUrl } = options;
  const files = options.files ?? browserFiles;
  const seen = new Set<number>();
  /** When each try at making this game began, by the server's clock. */
  const began = new Map<number, number>();
  const names: Partial<Record<CardSlot, string>> = {};
  /** Sheets by slot: the last one asked for, and one without a list, which
   * waits for the list of all. */
  const asked = new Map<Fighter2Slot, number>();
  const bare = new Map<Fighter2Slot, string>();
  let list: Fighter2ArtManifest | null = null;
  let disposed = false;
  /** What did not load, to try once more when all files are in place. */
  const missing = new Set<() => void>();

  const load = async <T>(what: string, get: () => Promise<T>, use: (got: T) => void) => {
    for (let tries = 1; !disposed; tries++) {
      try {
        const got = await get();
        if (!disposed) use(got);
        return;
      } catch (cause) {
        // The robot stays, and the shape in the dark: the game itself reports
        // art it cannot load.
        console.warn(`[gym] ${what} could not be shown`, cause);
        if (tries >= TRIES) break;
        await new Promise((resolve) => setTimeout(resolve, options.retryMs ?? RETRY_MS));
      }
    }
    missing.add(() => void load(what, get, use));
  };

  const addNews = (piece: Omit<GymNews, 'width' | 'height' | 'picture'>, past: boolean) =>
    room.state.addNews({ ...piece, picture: null, width: 1, height: 1 }, past);

  const showSheet = (slot: Fighter2Slot, filename: string, past: boolean): void => {
    const turn = (asked.get(slot) ?? 0) + 1;
    asked.set(slot, turn);
    void load(
      filename,
      () => files.sheet(assetUrl(filename), slot === 'player', list?.fighters[slot] ?? null),
      ({ fighter, face }) => {
        // One that was painted again since is on its way.
        if (asked.get(slot) !== turn) return;
        if (!face) {
          bare.set(slot, filename);
          return;
        }
        if (slot === 'player') {
          if (fighter) room.showFighter(fighter);
          return;
        }
        const at = SLOTS[slot];
        room.state.setSlot(at, { face });
        const who = names[at] ?? (slot === 'boss' ? 'The champion' : `Rival ${slot.slice(-1)}`);
        addNews({ id: filename, label: `${who} is here!`, slot: at }, past);
      },
    );
  };

  const act = (action: GymAction, past: boolean): void => {
    switch (action.type) {
      case 'status':
        room.state.setStatus(action.text);
        break;
      case 'game':
        room.state.setGame(action);
        break;
      case 'names':
        Object.assign(names, action.names);
        for (const [slot, name] of Object.entries(action.names) as [CardSlot, string][])
          room.state.setSlot(slot, { name });
        break;
      case 'sheet':
        showSheet(action.slot, action.filename, past);
        break;
      case 'arena': {
        const { slot, filename } = action;
        void load(
          filename,
          () => files.arena(assetUrl(filename), slot === 'bout1'),
          ({ card, gate }) => {
            room.state.setSlot(slot, { arena: card });
            if (gate) room.showArena(gate);
            const label = slot === 'boss' ? 'The last arena' : `Arena ${slot.slice(-1)}`;
            addNews({ id: filename, label: `${label} is painted`, slot }, past);
          },
        );
        break;
      }
      case 'list':
        void load(
          action.filename,
          () => files.list(assetUrl(action.filename)),
          (got) => {
            list = got;
            for (const [slot, filename] of [...bare]) {
              bare.delete(slot);
              showSheet(slot, filename, past);
            }
          },
        );
        break;
      case 'news': {
        const { id, label, filename } = action;
        const put = (picture: RoomPicture | null): void => {
          if (disposed) return;
          const { width = 1, height = 1 } = picture ?? {};
          room.state.addNews({ id, label, picture: picture?.picture ?? null, width, height }, past);
        };
        if (filename) files.picture(assetUrl(filename)).then(put, () => put(null));
        else put(null);
      }
    }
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
        for (const action of gymActions(event)) act(action, past);
      }
    },
    gameReady(ready = {}) {
      if (disposed) return;
      room.state.openGate(ready);
      // The game's files are all in place now, whatever went wrong before.
      const again = [...missing];
      missing.clear();
      for (const retry of again) retry();
    },
    dispose() {
      disposed = true;
    },
  };
}

// ------------------------------------------------------------- in a browser

/** A sheet is painted again under the same name: never an older copy. */
async function fresh(url: string): Promise<Blob> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
}

/** Part of a picture, at another size. The browser does it as it decodes, off
 * the main thread. */
async function crop(
  blob: Blob | ImageBitmap,
  box: { x: number; y: number; w: number; h: number },
  size: { w: number; h: number },
): Promise<HTMLCanvasElement> {
  const small = await createImageBitmap(blob, box.x, box.y, box.w, box.h, {
    resizeWidth: size.w,
    resizeHeight: size.h,
    resizeQuality: 'medium',
  });
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  canvas.getContext('2d')!.drawImage(small, 0, 0);
  small.close();
  return canvas;
}

/** The middle of a picture, as wide as a shape needs of its whole height. */
const middle = (
  { width, height }: { width: number; height: number },
  shape: { w: number; h: number },
) => {
  const w = Math.min(width, Math.round((height * shape.w) / shape.h));
  return { x: Math.round((width - w) / 2), y: 0, w, h: height };
};

const browserFiles: GymFiles = {
  async sheet(url, wanted, list) {
    const blob = await fresh(url);
    const about = sheetList(new Uint8Array(await blob.arrayBuffer())) ?? list;
    if (!about) return { fighter: null, face: null };
    return inTurn(async () => {
      const { x, y, size } = about.face;
      if (!wanted) {
        const box = { x, y, w: size, h: size };
        return { fighter: null, face: await crop(blob, box, box) };
      }
      const sheet = await createImageBitmap(blob);
      const canvas = await sheetCanvas(sheet);
      sheet.close();
      const fighter = paintedFighter(canvas, about);
      return { fighter, face: canvas };
    });
  },
  async arena(url, first) {
    const blob = await fresh(url);
    return inTurn(async () => {
      const whole = await createImageBitmap(blob);
      try {
        return {
          card: await crop(whole, middle(whole, SLOT_ARENA), SLOT_ARENA),
          gate: first ? await crop(whole, middle(whole, GYM_GATE), GYM_GATE) : null,
        };
      } finally {
        whole.close();
      }
    });
  },
  async list(url) {
    const list = JSON.parse(await (await fresh(url)).text()) as Fighter2ArtManifest;
    if (list.version !== 1) throw new Error('its list is of a later version');
    return list;
  },
  picture: (url) => loadRoomPicture(url, 'picture'),
};
