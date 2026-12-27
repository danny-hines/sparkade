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
import { decode, inTurn } from '../loading-room/pictures';
import { copySheet, sheetCanvas } from '../loading-room/sheets';
import about from './art/art.json';
import boxerUrl from './art/boxer.webp';
import dancerUrl from './art/dancer.webp';
import gymUrl from './art/gym.webp';
import playerUrl from './art/player.webp';
import sumoUrl from './art/sumo.webp';

/** A robot that could not be unpacked, for want of memory, is tried again. */
const RETRY_MS = 1000;

type Listed = Pick<Fighter2Art, 'frames' | 'moves' | 'face' | 'voice'>;
const listed = about as unknown as Record<
  'player' | RobotName,
  Listed & Pick<GymRobot, 'scrap' | 'width' | 'height'>
>;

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
      return { image, width: image.width, height: image.height };
    }),
    decode(playerUrl).then(async (sheet) => {
      const canvas = await sheetCanvas(sheet);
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
