// Runs the test dungeon from a generation's events: hands it each thing that is
// painted for the game, and fills the map in its strip. Give it every event as it
// arrives; repeats are ignored. Whether the game can be played is the shell's to
// say (`gameReady`): the events run ahead of a cabinet that still has to download
// it.
import {
  CARD_PICTURE,
  testDungeonKey,
  type DungeonPiece,
  type PaintedRooms,
  type TestDungeon,
} from '@sparkade/archetypes';
import {
  ADVENTURE2_ART_ROLE,
  ADVENTURE2_FIGURE_ROLES,
  ADVENTURE2_MUSIC_ROLES,
  ADVENTURE2_ROOM_ROLES,
  DISPLAY_SCALE,
  adventure2List,
  type Adventure2ArtManifest,
  type Adventure2Figure,
  type Adventure2Idea,
  type Adventure2PictureList,
  type Adventure2Sheet,
  type GenerationFeedEvent,
} from '@sparkade/shared';
import { roomActions } from '../loading-room/feed';
import { inTurn } from '../loading-room/pictures';
import { cropped, freshFile, middleOf, sheetCanvas, type Box } from '../loading-room/sheets';
import type { RoomFeed } from '../loading-room/stage';

/** A file that did not load is tried again this often, this many times. */
const RETRY_MS = 3000;
const TRIES = 4;

/** Which of the two kinds of adventure is made: the job's first event says. */
export function dungeonIdea(events: readonly GenerationFeedEvent[]): Adventure2Idea {
  return events.some(({ payload }) => payload?.idea === 'worlds') ? 'worlds' : 'hook';
}

export type DungeonAction =
  | { type: 'status'; text: string }
  /** Its pictures are being painted from here on. */
  | { type: 'painting' }
  | { type: 'game'; title: string; accent: string | null; areas: readonly string[] }
  | { type: 'figure'; name: Adventure2Figure; filename: string }
  | { type: 'gear'; filename: string }
  /** The dungeon's own rooms, in the game's look, in one of its worlds. */
  | { type: 'room'; world: number; filename: string }
  /** Something for the map alone. */
  | { type: 'card'; piece: DungeonPiece; filename: string }
  | { type: 'music'; filename: string }
  /** The one list of all the art. */
  | { type: 'list'; filename: string };

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [];

function assetAction(role: string, filename: string): DungeonAction | null {
  const figure = (Object.keys(ADVENTURE2_FIGURE_ROLES) as Adventure2Figure[]).find(
    (name) => ADVENTURE2_FIGURE_ROLES[name] === role,
  );
  if (figure) return { type: 'figure', name: figure, filename };
  const world = (ADVENTURE2_ROOM_ROLES as readonly string[]).indexOf(role);
  if (world >= 0) return { type: 'room', world, filename };
  const area = /^adventure2GroundArea(\d)World1$/.exec(role);
  if (area) return { type: 'card', piece: `area${area[1]}` as DungeonPiece, filename };
  switch (role) {
    case 'adventure2Props':
      return { type: 'gear', filename };
    case 'storyIntro':
      return { type: 'card', piece: 'story', filename };
    case 'keyArt':
      return { type: 'card', piece: 'cover', filename };
    case ADVENTURE2_MUSIC_ROLES.level1:
      return { type: 'music', filename };
    case ADVENTURE2_ART_ROLE:
      return { type: 'list', filename };
    default:
      return null;
  }
}

/** What one event means for the test dungeon, in order; often nothing. */
export function dungeonActions(event: GenerationFeedEvent): DungeonAction[] {
  const { kind, payload } = event;
  if (kind === 'asset') {
    const filename = String(payload?.filename ?? '');
    const action = filename ? assetAction(String(payload?.role ?? ''), filename) : null;
    return action ? [action] : [];
  }
  const painting: DungeonAction[] =
    event.stage === 'building-assets' && kind === 'progress' ? [{ type: 'painting' }] : [];
  return painting.concat(
    roomActions(event).flatMap((action): DungeonAction[] => {
      if (action.type === 'status') return [action];
      if (action.type !== 'game') return [];
      return [{ ...action, areas: strings(payload?.levelNames).slice(0, 3) }];
    }),
  );
}

type Card = CanvasImageSource | null;

/** What the dungeon needs of files, for tests without a browser. */
export interface DungeonFiles {
  /** A figure's sheet, at the size it is drawn at, and how it is shown on the
   * map; null while nothing says what is where in it. */
  figure(
    url: string,
    name: Adventure2Figure,
    list: Adventure2Sheet | null,
  ): Promise<{ sheet: Parameters<TestDungeon['showFigure']>[1]; card: Card } | null>;
  gear(
    url: string,
    list: Adventure2ArtManifest['props'] | null,
  ): Promise<{ props: Parameters<TestDungeon['showGear']>[0]; card: Card } | null>;
  /** The dungeon's rooms; null when they were painted for others than `key`'s. */
  rooms(urls: readonly string[], key: string): Promise<PaintedRooms | null>;
  card(url: string): Promise<Card>;
  music(url: string): Promise<ArrayBuffer>;
  list(url: string): Promise<Adventure2ArtManifest>;
}

export function createDungeonFeed(options: {
  room: Pick<TestDungeon, 'state' | 'showGear' | 'showRooms' | 'showFigure' | 'record'>;
  idea: Adventure2Idea;
  /** A finished file's address. */
  assetUrl(filename: string): string;
  files?: DungeonFiles;
  retryMs?: number;
}): RoomFeed {
  const { room, idea, assetUrl } = options;
  const { state } = room;
  const files = options.files ?? browserFiles;
  const seen = new Set<number>();
  /** When each try at making this game began, by the server's clock. */
  const began = new Map<number, number>();
  /** The rooms in each of the worlds, shown once they are all here. */
  const worlds: string[] = [];
  /** What does not say what is where in it, and waits for the list of all. */
  let bare: ((list: Adventure2ArtManifest) => void)[] = [];
  let list: Adventure2ArtManifest | null = null;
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
        // The workshop's own stays: the game itself reports art it cannot load.
        console.warn(`[test-dungeon] ${what} could not be shown`, cause);
        if (tries >= TRIES) break;
        await new Promise((resolve) => setTimeout(resolve, options.retryMs ?? RETRY_MS));
      }
    }
    missing.add(() => void load(what, get, use));
  };

  const showFigure = (name: Adventure2Figure, filename: string, past: boolean): void =>
    void load(
      filename,
      () => files.figure(assetUrl(filename), name, list?.figures[name] ?? null),
      (got) => {
        if (!got) {
          if (!list) bare.push(() => showFigure(name, filename, past));
          return;
        }
        room.showFigure(name, got.sheet, got.card);
        // The hero and the guardian are on the map once they have stepped in.
        if (name === 'foe1' || name === 'foe2') state.arrive('foes', got.card, past);
      },
    );

  const showGear = (filename: string, past: boolean): void =>
    void load(
      filename,
      () => files.gear(assetUrl(filename), list?.props ?? null),
      (got) => {
        if (!got) {
          if (!list) bare.push(() => showGear(filename, past));
          return;
        }
        room.showGear(got.props);
        state.arrive('gear', got.card, past);
      },
    );

  const act = (action: DungeonAction, past: boolean): void => {
    switch (action.type) {
      case 'status':
        state.setStatus(action.text);
        break;
      case 'painting':
        state.setPainting();
        break;
      case 'game':
        state.setGame(action);
        state.setAreas(action.areas);
        break;
      case 'figure':
        // It charges in the last fight alone.
        if (action.name !== 'charge') showFigure(action.name, action.filename, past);
        break;
      case 'gear':
        showGear(action.filename, past);
        break;
      case 'room': {
        worlds[action.world] = action.filename;
        const wanted = idea === 'worlds' ? 2 : 1;
        if (worlds.filter(Boolean).length < wanted) break;
        const urls = worlds.slice(0, wanted).map(assetUrl);
        void load(
          'the painted rooms',
          () => files.rooms(urls, testDungeonKey(idea)),
          (painted) => painted && room.showRooms(painted),
        );
        break;
      }
      case 'card':
        void load(
          action.filename,
          () => files.card(assetUrl(action.filename)),
          (card) => state.arrive(action.piece, card, past),
        );
        break;
      case 'music':
        void load(
          action.filename,
          () => files.music(assetUrl(action.filename)),
          (file) => room.record(file),
        );
        break;
      case 'list':
        void load(
          action.filename,
          () => files.list(assetUrl(action.filename)),
          (got) => {
            list = got;
            const waiting = bare;
            bare = [];
            for (const show of waiting) show(got);
          },
        );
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
        state.setBuildTime((at - began.get(event.attempt)!) / 1000);
        for (const action of dungeonActions(event)) act(action, past);
      }
    },
    gameReady() {
      if (disposed) return;
      state.open();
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

/** Which frame shows who it is, and how much of its cell: from how far down, and
 * how much of its height. */
const PORTRAITS: Partial<Record<Adventure2Figure, { n: number; top: number; tall: number }>> = {
  heroWalk: { n: 0, top: 0.15, tall: 0.5 },
  foe1: { n: 0, top: 0.25, tall: 0.5 },
  foe2: { n: 0, top: 0.25, tall: 0.5 },
  guardian: { n: 1, top: 0.38, tall: 0.42 },
};

/** Where that is, in canvas pixels of the sheet as it was painted. */
export function portraitBox(
  name: Adventure2Figure,
  { columns, rows, cell }: Adventure2Sheet,
  sheet: { width: number; height: number },
): Box | null {
  const portrait = PORTRAITS[name];
  if (!portrait) return null;
  const { n, top, tall } = portrait;
  const k = sheet.width / (columns * cell[0]);
  const [cw, ch] = [cell[0] * k, cell[1] * k];
  if (n >= columns * rows) return null;
  const h = Math.min(ch * tall, (cw * CARD_PICTURE.h) / CARD_PICTURE.w);
  const w = (h * CARD_PICTURE.w) / CARD_PICTURE.h;
  return {
    x: Math.round((n % columns) * cw + (cw - w) / 2),
    y: Math.round(Math.floor(n / columns) * ch + ch * top),
    w: Math.round(w),
    h: Math.round(h),
  };
}

const listIn = async (blob: Blob): Promise<Adventure2PictureList> =>
  adventure2List(new Uint8Array(await blob.arrayBuffer()));

const browserFiles: DungeonFiles = {
  async figure(url, name, list) {
    const blob = await freshFile(url);
    const about = (await listIn(blob)).sheet ?? list;
    if (!about) return null;
    return inTurn(async () => {
      const painted = await createImageBitmap(blob);
      const box = portraitBox(name, about, painted);
      const card = box && (await cropped(painted, box, CARD_PICTURE));
      // At the size it is drawn at, made so away from the main thread.
      const small = await createImageBitmap(painted, {
        resizeWidth: about.columns * about.cell[0] * DISPLAY_SCALE,
        resizeHeight: about.rows * about.cell[1] * DISPLAY_SCALE,
        resizeQuality: 'medium',
      });
      painted.close();
      return { sheet: { ...about, image: await sheetCanvas(small) }, card };
    });
  },
  async gear(url, list) {
    const blob = await freshFile(url);
    const cuts = (await listIn(blob)).props ?? list;
    if (!cuts) return null;
    return inTurn(async () => {
      const image = await sheetCanvas(await createImageBitmap(blob));
      const props = Object.fromEntries(
        Object.entries(cuts).map(([name, cut]) => [name, { ...cut, image }]),
      );
      return { props, card: gearCard(props.post ?? props.stone, props.stone) };
    });
  },
  async rooms(urls, key) {
    const blobs = await Promise.all(urls.map(freshFile));
    const lists = await Promise.all(blobs.map(listIn));
    const about = lists[0]?.room;
    if (!about || lists.some(({ room }) => room?.key !== key)) return null;
    const paintings: HTMLCanvasElement[] = [];
    for (const blob of blobs)
      paintings.push(await inTurn(async () => sheetCanvas(await createImageBitmap(blob))));
    return {
      paintings,
      glow: about.glow,
      names: about.names,
      done() {
        for (const canvas of paintings) canvas.width = canvas.height = 0;
      },
    };
  },
  async card(url) {
    const blob = await freshFile(url);
    return inTurn(async () => {
      const whole = await createImageBitmap(blob);
      try {
        return await cropped(whole, middleOf(whole, CARD_PICTURE), CARD_PICTURE);
      } finally {
        whole.close();
      }
    });
  },
  music: async (url) => (await freshFile(url)).arrayBuffer(),
  async list(url) {
    const list = JSON.parse(await (await freshFile(url)).text()) as Adventure2ArtManifest;
    if (list.version !== 1) throw new Error('its list is of a later version');
    return list;
  },
};

type Cut = Box & { image: HTMLCanvasElement };
/** Two things side by side, or one in the middle. */
function gearCard(first: Cut | undefined, second: Cut | undefined): HTMLCanvasElement {
  const { w, h } = CARD_PICTURE;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const x = canvas.getContext('2d')!;
  const cuts = [...new Set([first, second])].filter((cut): cut is Cut => !!cut);
  cuts.forEach((cut, n) => {
    const room = w / cuts.length;
    const k = Math.min((room - 12) / cut.w, (h - 14) / cut.h);
    const [cw, ch] = [cut.w * k, cut.h * k];
    x.drawImage(
      cut.image,
      cut.x,
      cut.y,
      cut.w,
      cut.h,
      room * n + (room - cw) / 2,
      (h - ch) / 2,
      cw,
      ch,
    );
  });
  return canvas;
}
