// Loads the test track's own painted art, which ships with the shell (made by
// scripts/track-art.mts). All of it is there before the track opens; a file
// that will not load rejects, and there is no test track.
import type { TestTrackArt } from '@sparkade/archetypes';
import { decode } from '../loading-room/pictures';
import art from './art/art.json';
import bitsUrl from './art/bits.webp';
import floorUrl from './art/floor.webp';
import padUrl from './art/pad.webp';
import robotWheelsUrl from './art/robot-wheels.webp';
import robotUrl from './art/robot.webp';
import signsUrl from './art/signs.webp';
import toysUrl from './art/toys.webp';
import trackUrl from './art/track.webp';
import wallsUrl from './art/walls.webp';

/** The workshop's walls: how far down the picture the floor meets them, and
 * what far things fade into. */
const WALLS = { horizon: 0.93, skyTall: 0.357, haze: [0.035, 0.045, 0.15] } as const;

let loading: Promise<TestTrackArt> | null = null;

/** The art, loaded once and kept until it is released; a failed load is tried
 * again. */
export function loadTrackArt(): Promise<TestTrackArt> {
  loading ??= loadAll().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}
/** Let the art go. A track that is open keeps what it has. */
export function releaseTrackArt(): void {
  loading = null;
}

async function loadAll(): Promise<TestTrackArt> {
  const [sky, road, floor, props, craft, wheels, bits, pad, signs] = await Promise.all(
    [
      wallsUrl,
      trackUrl,
      floorUrl,
      toysUrl,
      robotUrl,
      robotWheelsUrl,
      bitsUrl,
      padUrl,
      signsUrl,
    ].map(decode) as unknown as readonly Promise<ImageBitmap>[],
  );
  return {
    ...WALLS,
    sky: sky!,
    wraps: true,
    road: road!,
    ground: floor!,
    rock: floor!,
    inner: floor!,
    props: props!,
    craft: craft!,
    sheet: art.sheet as unknown as TestTrackArt['sheet'],
    wheels: wheels!,
    bits: bits!,
    pad: pad!,
    signs: signs!,
    parts: art.signs as unknown as TestTrackArt['parts'],
  };
}
