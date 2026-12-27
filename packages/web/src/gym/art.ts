// Loads the gym's own painted art, which ships with the shell (made by
// scripts/gym-art.mts). Everything is loaded before the gym opens; a file that
// will not load rejects, and there is no gym.
import {
  GYM_ROBOTS,
  letGo,
  type GymArt,
  type GymRobot,
  type PaintedFighter,
  type RobotName,
} from '@sparkade/archetypes';
import type { Fighter2Art } from '@sparkade/shared';
import { loadFightSounds } from '../fight-sounds/load';
import { decode } from '../loading-room/pictures';
import about from './art/art.json';
import boxerUrl from './art/boxer.webp';
import dancerUrl from './art/dancer.webp';
import gymUrl from './art/gym.webp';
import playerUrl from './art/player.webp';
import sumoUrl from './art/sumo.webp';

/** Rows of a sheet that go to the graphics chip at once: two megabytes, which
 * a Pi 3 takes in within a frame. */
const BAND = 256;
/** No sheet is wider: it is as large as a Pi 3 takes a picture. */
const SHEET_WIDTH = 2048;
/** A robot that could not be unpacked, for want of memory, is tried again. */
const RETRY_MS = 1000;

type Listed = Pick<Fighter2Art, 'frames' | 'moves' | 'face' | 'voice'>;
const listed = about as unknown as Record<
  'player' | RobotName,
  Listed & Pick<GymRobot, 'scrap' | 'width' | 'height'>
>;

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    // A page in the background gets no frames, and must load all the same.
    if (document.hidden) setTimeout(resolve, 0);
    else requestAnimationFrame(() => resolve());
  });

/** One band, in ordinary memory, for every sheet. The browser keeps a picture
 * that was drawn from graphics memory long after it is closed, so bands made of
 * pictures would leave a whole sheet behind each time: a Pi 3 ran out. */
let strip: CanvasRenderingContext2D | null = null;
function bandOf(sheet: ImageBitmap, y: number): HTMLCanvasElement {
  strip ??= Object.assign(document.createElement('canvas'), {
    width: SHEET_WIDTH,
    height: BAND,
  }).getContext('2d', { willReadFrequently: true })!;
  strip.clearRect(0, 0, SHEET_WIDTH, BAND);
  strip.drawImage(sheet, 0, -y);
  return strip.canvas;
}

/** Copies a sheet onto a canvas, a band a frame: the sparring goes on. `turn`:
 * how many degrees its colours are turned by. */
async function copySheet(sheet: ImageBitmap, onto: HTMLCanvasElement, turn = 0): Promise<void> {
  const ctx = onto.getContext('2d')!;
  const { width, height } = sheet;
  for (let y = 0; y < height; y += BAND) {
    const h = Math.min(BAND, height - y);
    // Without filters every robot keeps its own colours.
    ctx.filter = turn ? `hue-rotate(${turn}deg)` : 'none';
    ctx.drawImage(bandOf(sheet, y), 0, 0, width, h, 0, y, width, h);
    await nextFrame();
  }
}

export async function sheetCanvas(sheet: ImageBitmap): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = sheet.width;
  canvas.height = sheet.height;
  await copySheet(sheet, canvas);
  return canvas;
}

/** One is unpacked at a time: a sheet is 13 MB then, and a Pi 3 has little
 * memory left. */
let unpacking: Promise<unknown> = Promise.resolve();
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const turn = unpacking.then(work);
  unpacking = turn.catch(() => {});
  return turn;
}

export const paintedFighter = (
  sheet: HTMLCanvasElement,
  { frames, moves, face, voice }: Listed,
): PaintedFighter => ({
  sheet,
  frames,
  moves,
  face: { image: sheet, ...face },
  ...(voice ? { voice } : {}),
});

async function loadRobot(name: RobotName, url: string): Promise<GymRobot> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Room art could not be loaded (HTTP ${response.status})`);
  const packed = await response.blob();
  const { width, height, ...about } = listed[name];
  const copy: GymRobot['copy'] = (onto, turn, done) => {
    inTurn(async () => {
      const sheet = await createImageBitmap(packed);
      try {
        await copySheet(sheet, onto, turn);
      } finally {
        sheet.close();
      }
    }).then(done, (cause: unknown) => {
      console.warn(`[gym] the ${name} robot could not be unpacked`, cause);
      setTimeout(() => copy(onto, turn, done), RETRY_MS);
    });
  };
  return { ...about, width, height, copy };
}

const ROBOT_URLS: Record<RobotName, string> = { boxer: boxerUrl, dancer: dancerUrl, sumo: sumoUrl };

let loading: Promise<GymArt> | null = null;

/** The art, loaded once and kept until it is released; a failed load is tried
 * again. */
export function loadGymArt(): Promise<GymArt> {
  loading ??= loadAll().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Let the art go. A gym that is open keeps what it has. */
export function releaseGymArt(): void {
  loading = null;
}

async function loadAll(): Promise<GymArt> {
  const [sounds, wall, player, ...robots] = await Promise.all([
    loadFightSounds(['robot']),
    decode(gymUrl).then(async (wall) => {
      const image = await sheetCanvas(wall);
      wall.close();
      return { image, width: image.width, height: image.height };
    }),
    decode(playerUrl).then(async (sheet) => {
      const canvas = await sheetCanvas(sheet);
      sheet.close();
      // Until their own fighter is here the player is one of the robots.
      return paintedFighter(canvas, { ...listed.player, voice: 'robot' });
    }),
    ...GYM_ROBOTS.map((name) => loadRobot(name, ROBOT_URLS[name])),
  ]);
  return {
    wall,
    player,
    robots: Object.fromEntries(GYM_ROBOTS.map((name, n) => [name, robots[n]!])) as GymArt['robots'],
    ...(sounds ? { sounds } : {}),
    playerGone() {
      letGo(player.sheet);
      // Another gym, after a build that failed, loads it again.
      releaseGymArt();
    },
  };
}
