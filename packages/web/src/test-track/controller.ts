// Runs the test track from a generation's events: hands it the game's track,
// land and racers as soon as everything each needs is painted, and keeps its
// status display and boards up to date. Give it every event as it arrives;
// repeats are ignored. Whether the game can be played is the shell's to say
// (`gameReady`): the events run ahead of a cabinet that still has to download
// it.
import {
  STOPS,
  TRACK_BOARDS,
  WAYS,
  lookCut,
  racerCut,
  type Cut,
  type LookName,
  type TestTrack,
  type Work,
} from '@sparkade/archetypes';
import {
  GENERATED_GAME_ASSET_FILES,
  RACING2_ART_ROLE,
  RACING2_MUSIC_ROLES,
  RACING2_PICTURE_ROLES,
  RACING2_RACES,
  RACING2_SKY_ROLES,
  type GeneratedGameAssetRole,
  type GenerationFeedEvent,
  type Racing2ArtManifest,
  type Racing2Picture,
  type Racing2Plan,
  type Racing2Sky,
} from '@sparkade/shared';
import { roomActions } from '../loading-room/feed';
import type { RoomFeed } from '../loading-room/stage';
import type { LandMaker } from './land';

/** What could not be loaded is tried again this often, this many times. */
const RETRY_MS = 3000;
const TRIES = 4;

/** A picture file: its bytes, and all of it decoded. */
export interface Painted {
  blob: Blob;
  bitmap: ImageBitmap;
}
/** How the track gets at files. Tests bring their own. */
export interface TrackFiles {
  /** `scale`: of its size. `exact`: numbers, not colours. */
  picture(url: string, how?: { scale?: number; exact?: boolean }): Promise<Painted>;
  bytes(url: string): Promise<ArrayBuffer>;
  json(url: string): Promise<unknown>;
  /** A part of a picture, small. */
  cut(picture: Painted, cut: Cut): Promise<ImageBitmap>;
}

const got = async (url: string): Promise<Response> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
};
/** One large picture is decoded at a time: a Pi 3 has little memory left. */
let decoding: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const turn = decoding.then(work);
  decoding = turn.catch(() => {});
  return turn;
};
export const browserFiles: TrackFiles = {
  async picture(url, { scale = 1, exact = false } = {}) {
    const blob = await (await got(url)).blob();
    return inTurn(async () => {
      const bitmap = await createImageBitmap(
        blob,
        exact ? { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } : {},
      );
      if (scale === 1) return { blob, bitmap };
      const [resizeWidth, resizeHeight] = [bitmap.width * scale, bitmap.height * scale];
      bitmap.close();
      return {
        blob,
        bitmap: await createImageBitmap(blob, {
          resizeWidth,
          resizeHeight,
          resizeQuality: 'medium',
        }),
      };
    });
  },
  bytes: async (url) => (await got(url)).arrayBuffer(),
  json: async (url) => (await got(url)).json(),
  // From the file again: a browser shrinks as it decodes, off the main thread.
  cut: ({ blob }, { from: [x, y, w, h], size: [resizeWidth, resizeHeight] }) =>
    createImageBitmap(blob, x, y, w, h, { resizeWidth, resizeHeight, resizeQuality: 'medium' }),
};

/** What a board shows of a painting: 940 by 372 on it. */
const BOARD_CUT: Record<'sky' | 'scene', (size: { width: number; height: number }) => Cut> = {
  sky: ({ width, height }) => {
    const w = Math.min(width * 0.45, (height * 0.86 * 940) / 372);
    return { from: [width * 0.2, height * 0.12, w, (w * 372) / 940], size: [704, 279] };
  },
  scene: ({ width, height }) => {
    const w = Math.min(width, (height * 940) / 372);
    return { from: [(width - w) / 2, 0, w, (w * 372) / 940], size: [704, 279] };
  },
};

/** A line of news for each finished file; the rest are not worth one. */
const NEWS: Partial<Record<GeneratedGameAssetRole, { look: LookName | null; label: string }>> = {
  racing2Road: { look: 'road', label: 'The track' },
  racing2Ground: { look: 'ground', label: 'The land' },
  racing2Rock: { look: null, label: 'The trackside' },
  racing2Inner: { look: null, label: 'The tunnel' },
  racing2Water: { look: null, label: 'The water' },
  racing2Towers: { look: null, label: 'The skyscrapers' },
  racing2Things: { look: null, label: 'More sights' },
  racing2Props: { look: 'props', label: 'The scenery' },
  racing2SkyLevel1: { look: 'sky1', label: 'Race 1 sky' },
  racing2SkyLevel2: { look: 'sky2', label: 'Race 2 sky' },
  racing2SkyLevel3: { look: 'sky3', label: 'Race 3 sky' },
  storyIntro: { look: 'intro', label: 'Opening scene' },
  storyBoss: { look: 'boss', label: 'The champion' },
  storyVictory: { look: 'victory', label: 'Winning scene' },
  storyDefeat: { look: 'defeat', label: 'Losing scene' },
};
/** What is painted for the land, in the order it goes up. */
const LAND = ['ground', 'rock', 'inner', 'props'] as const;

const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [];

export function createTrackFeed(options: {
  room: Pick<
    TestTrack,
    | 'state'
    | 'looks'
    | 'layTrack'
    | 'layLand'
    | 'dress'
    | 'then'
    | 'board'
    | 'record'
    | 'sheetScale'
  >;
  maker: LandMaker;
  /** A finished file's address. */
  assetUrl(filename: string): string;
  files?: TrackFiles;
  retryMs?: number;
}): RoomFeed {
  const { room, maker, files = browserFiles, retryMs = RETRY_MS } = options;
  const { state, looks } = room;
  const url = (role: GeneratedGameAssetRole) => options.assetUrl(GENERATED_GAME_ASSET_FILES[role]);
  const seen = new Set<number>();
  /** When each try at making this game began, by the server's clock. */
  const began = new Map<number, number>();
  let disposed = false;

  // What is known of the game, and which of its files are there.
  let plan: Racing2Plan | null = null;
  let light: Racing2Sky | null = null;
  let manifest: Racing2ArtManifest | null = null;
  let levels: string[] = [];
  let rivals: string[] = [];
  let composed = false;
  let painting = false;
  let playable = false;
  let whole = false;
  const stored = new Set<GeneratedGameAssetRole>();

  /** The file one of the land's pictures is in: the place may have none of its
   * own. */
  const roleOf = (picture: Racing2Picture): GeneratedGameAssetRole =>
    RACING2_PICTURE_ROLES[(plan?.standIns[picture] as Racing2Picture | undefined) ?? picture];
  const has = (...pictures: Racing2Picture[]) =>
    // Its description is stored last: then everything is there.
    !!manifest || pictures.every((picture) => stored.has(roleOf(picture)));
  /** Racers on the water have it for a road; in a city the others see it too. */
  const afloat = () => !!plan && plan.ride !== 'hover' && WAYS[plan.ride].surface === 'water';
  const seesWater = () => plan?.place === 'city' && !afloat();
  /** What it brings of its own. The game's list has the last word: towers that
   * could not be painted leave its city in the air a plain one. */
  const own = () => {
    const { city, liquid } = manifest ?? plan ?? {};
    return { ...(city ? { city } : {}), ...(liquid ? { liquid } : {}) };
  };

  // ------------------------------------------------------ once each, with tries

  type Job = { state: 'busy' | 'missing' | 'done'; again(): void };
  const jobs = new Map<string, Job>();
  const once = (name: string, ready: unknown, work: () => Promise<void>): void => {
    if (!ready || jobs.has(name) || disposed) return;
    const run = async () => {
      job.state = 'busy';
      for (let tries = 1; !disposed; tries++) {
        try {
          await work();
          job.state = 'done';
          if (!disposed) look();
          return;
        } catch (cause) {
          if (disposed) return;
          // The toys stay where this would have come: the game itself reports
          // art it cannot load.
          console.warn(`[test-track] ${name} could not be shown`, cause);
          if (tries >= TRIES) break;
          await new Promise((resolve) => setTimeout(resolve, retryMs));
        }
      }
      job.state = 'missing';
    };
    const job: Job = { state: 'busy', again: () => void run() };
    jobs.set(name, job);
    void run();
  };
  const isDone = (name: string) => jobs.get(name)?.state === 'done';

  /** Loads pictures and lets the decoded ones go once they are on the chip. */
  const handing = async (
    wanted: readonly Promise<Painted>[],
    hand: (pictures: ImageBitmap[]) => void,
  ): Promise<void> => {
    const results = await Promise.allSettled(wanted);
    const pictures = results.flatMap((one) =>
      one.status === 'fulfilled' ? [one.value.bitmap] : [],
    );
    const close = () => {
      for (const picture of pictures) picture.close();
    };
    const failed = results.find((one) => one.status === 'rejected');
    if (failed || disposed) {
      close();
      if (failed) throw (failed as PromiseRejectedResult).reason;
      return;
    }
    hand(pictures);
    room.then(close);
  };

  // ------------------------------------------------ everything that can be done

  function look(): void {
    if (disposed) return;
    const world = plan;
    const kind = world && { ride: world.ride, place: world.place };
    const at = kind && { ...kind, ...own() };
    const more = [
      ...(seesWater() ? (['water'] as const) : []),
      ...(at?.city && at.place === 'clouds' ? (['towers'] as const) : []),
    ];
    once('track', at && has(afloat() ? 'water' : 'road'), async () => {
      const laid = await maker.land({ what: 'track', ...at! });
      await handing([files.picture(url(roleOf(afloat() ? 'water' : 'road')))], ([road]) =>
        room.layTrack(at!, laid, road!),
      );
    });
    once(
      'land',
      at &&
        light &&
        isDone('track') &&
        has(...LAND, ...more) &&
        (manifest || stored.has(RACING2_SKY_ROLES.level1)),
      async () => {
        const { light: sun, bodies, haze, horizon, tall } = light!;
        const ask = { ...at!, ...(sun ? { light: sun } : {}), ...(bodies ? { bodies } : {}) };
        const laid = await maker.land({ what: 'around', ...ask });
        const names = [...LAND, ...more];
        await handing(
          [
            files.picture(url(RACING2_SKY_ROLES.level1)),
            ...names.map((name) =>
              files.picture(url(roleOf(name)), name === 'props' ? { scale: room.sheetScale } : {}),
            ),
          ],
          ([sky, ground, rock, inner, props, ...others]) =>
            room.layLand(ask, {
              laid,
              sky: sky!,
              // The wide cell's height over its width (the server's `wide`).
              about: { haze, horizon, skyTall: tall, wraps: true, wide: manifest?.wide ?? 0.498 },
              ground: ground!,
              rock: rock!,
              inner: inner!,
              props: props!,
              ...Object.fromEntries(more.map((name, n) => [name, others[n]!])),
            }),
        );
      },
    );
    once('racers', manifest, async () => {
      const { sheet, wheels, depths, beasts } = manifest!;
      const beside = wheels ? 'wheels' : depths ? 'depths' : null;
      await handing(
        [
          files.picture(url(RACING2_PICTURE_ROLES.racers), { scale: room.sheetScale }),
          ...(beside ? [files.picture(url(RACING2_PICTURE_ROLES[beside]), { exact: true })] : []),
        ],
        ([craft, map]) =>
          room.dress({
            sheet,
            craft: craft!,
            ...(map && beside ? { [beside]: map } : {}),
            ...(beasts ? { beasts } : {}),
          }),
      );
    });

    // The little pictures, which do not hold anything up.
    once('racer', manifest, async () => {
      const picture = await files.picture(url(RACING2_PICTURE_ROLES.racers));
      const cut = racerCut(manifest!.sheet, picture.bitmap);
      picture.bitmap.close();
      if (!cut) return;
      looks.keep('racer', await files.cut(picture, cut));
      state.tell({ id: 'racer', label: 'Five racers' }, late);
      state.finish('racers');
    });
    for (const [role, { look: name }] of Object.entries(NEWS) as [
      GeneratedGameAssetRole,
      { look: LookName | null },
    ][])
      if (name && name !== 'racer') once(name, stored.has(role), () => keep(role, name));
    if (kind)
      RACING2_RACES.forEach((race, level) =>
        once(`map ${level}`, levels.length, async () => {
          const map = await maker.map({
            ...kind,
            level: level as 0 | 1 | 2,
            seed: world.seeds[race],
          });
          if (level) return;
          looks.map = map;
          looks.renew();
          room.board(TRACK_BOARDS.race(1, levels[0] ?? 'Race 1', map));
        }),
      );
    once('music', stored.has(RACING2_MUSIC_ROLES.level1), async () =>
      room.record(await files.bytes(url(RACING2_MUSIC_ROLES.level1))),
    );
    once('rivals', at && rivals.length, async () => {
      room.board(
        TRACK_BOARDS.rivals(
          rivals.map((name, n) => ({ name, color: world!.colors[n + 1] ?? '#ffffff' })),
        ),
      );
    });

    if (looks.has('sky1') && looks.has('ground') && looks.has('props')) state.finish('world');
    state.setWorks(works());
  }

  /** A small copy for the status display, and for some a board of their own. */
  async function keep(role: GeneratedGameAssetRole, name: LookName): Promise<void> {
    const picture = await files.picture(url(role));
    const { width, height } = picture.bitmap;
    picture.bitmap.close();
    looks.keep(
      name,
      await files.cut(picture, lookCut(name as Exclude<LookName, 'racer'>, { width, height })),
    );
    state.tell({ id: name, label: NEWS[role]!.label }, late);
    if (name === 'road') state.finish('track');
    const level = { sky2: 1, sky3: 2 }[name as string];
    if (name === 'intro') state.finish('story');
    if (level === undefined && name !== 'intro') return;
    const board = await files.cut(picture, BOARD_CUT[level ? 'sky' : 'scene']({ width, height }));
    room.board(
      TRACK_BOARDS.picture(
        board,
        board.width,
        board.height,
        level ? `Race ${level + 1}: ${levels[level] ?? ''}` : 'Opening scene',
      ),
    );
  }

  /** What is still being made, for the line under the little road. */
  function works(): Work[] {
    if (!state.title) return [];
    const skies = RACING2_RACES.filter((race) => !stored.has(RACING2_SKY_ROLES[race])).length;
    const paints = painting || !!plan;
    return [
      { what: 'Planning 3 races', done: rivals.length > 0 || paints },
      { what: 'Signing up rivals', done: rivals.length > 0 || painting },
      { what: 'Writing the music', done: composed || painting },
      ...(paints
        ? [
            { what: 'Painting the track', done: has(afloat() ? 'water' : 'road') },
            {
              what: skies === 1 ? 'Painting the last sky' : `Painting ${skies} skies`,
              done: !skies || !!manifest,
            },
            { what: 'Painting the land', done: has('ground', 'rock', 'props') },
            { what: 'Painting 5 racers', done: !!manifest },
            ...(plan?.recorded
              ? [{ what: 'Recording 4 songs', done: stored.has(RACING2_MUSIC_ROLES.boss) }]
              : []),
            {
              what: 'Painting the story',
              done: (['storyIntro', 'storyBoss', 'storyVictory', 'storyDefeat'] as const).every(
                (role) => stored.has(role),
              ),
            },
          ]
        : []),
    ];
  }

  // -------------------------------------------------------------- each event

  /** The events being taken in now happened before the player came. */
  let late = false;
  const take = (event: GenerationFeedEvent): void => {
    const payload = event.payload ?? {};
    for (const action of roomActions(event)) {
      if (action.type === 'status') state.setStatus(action.text);
      if (action.type !== 'game') continue;
      state.setGame(action);
      looks.title = action.title;
      if (action.accent) looks.accent = action.accent;
      looks.renew();
      state.tell({ id: 'title', label: action.title.slice(0, 26) }, late);
      state.finish('name');
      levels = texts(payload.levelNames);
      if (!late) room.board(TRACK_BOARDS.title(action.title));
    }
    if (payload.unitsTotal === 3 && payload.unitsDone === 1) {
      state.tell({ id: 'courses', label: 'Three races' }, late);
      state.finish('courses');
    }
    if (typeof payload.bpm === 'number') {
      composed = true;
      state.tell({ id: 'notes', label: 'The tunes' }, late);
      if (!plan?.recorded) state.finish('music');
    }
    if (event.stage === 'building-assets') painting = true;
    if (Array.isArray(payload.rivals)) {
      rivals = texts(payload.rivals);
      state.tell({ id: 'rivals', label: 'Four rivals' }, late);
      state.finish('rivals');
    }
    if (payload.racing2 && !plan) know(payload.racing2 as Racing2Plan);
    if (payload.racing2Sky) light = payload.racing2Sky as Racing2Sky;
    if (event.kind !== 'asset') return;
    const role = String(payload.role ?? '') as GeneratedGameAssetRole;
    if (!(role in GENERATED_GAME_ASSET_FILES)) return;
    stored.add(role);
    const news = NEWS[role];
    if (news && !news.look) {
      // It may be lava, or slime.
      const label = role === 'racing2Water' && plan?.liquid ? 'The river' : news.label;
      state.tell({ id: role, label }, late);
    }
    if (role === RACING2_MUSIC_ROLES.level1) {
      state.tell({ id: 'music', label: 'The music' }, late);
      state.finish('music');
    }
    if (role === RACING2_ART_ROLE)
      once('description', true, async () => {
        const about = (await files.json(url(RACING2_ART_ROLE))) as Racing2ArtManifest;
        if (about.version !== 1) throw new Error('its art is of a later version');
        const { ride, place, races, colors } = about;
        if (!plan)
          know({
            ride,
            place,
            colors,
            seeds: {
              level1: races.level1.seed,
              level2: races.level2.seed,
              level3: races.level3.seed,
            },
            // What it brings of its own is read from the description itself.
            standIns: {},
            recorded: stored.has(RACING2_MUSIC_ROLES.level1),
          });
        light = races.level1.sky;
        manifest = about;
      });
  };
  const know = (what: Racing2Plan) => {
    plan = what;
    looks.colors = what.colors;
    looks.renew();
  };

  return {
    accept(events, { past = false } = {}) {
      if (disposed) return;
      late = past;
      for (const event of events) {
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        const at = Date.parse(event.at);
        if (!began.has(event.attempt)) began.set(event.attempt, at);
        state.setBuildTime((at - began.get(event.attempt)!) / 1000);
        take(event);
      }
      look();
    },
    gameReady({ finishing = false } = {}) {
      if (disposed) return;
      // Race 1 can be raced; what is still being made lights up when it is.
      if (!finishing && !whole) {
        whole = true;
        for (const stop of STOPS) state.finish(stop);
      }
      if (playable) return;
      playable = true;
      state.open();
      // The game's files are all in place now, whatever went wrong before.
      for (const job of jobs.values()) if (job.state === 'missing') job.again();
    },
    dispose() {
      disposed = true;
      maker.dispose();
    },
  };
}
