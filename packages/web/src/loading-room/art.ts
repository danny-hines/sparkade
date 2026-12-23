// Loads the loading room's own painted art, which ships with the shell
// (made by scripts/loading-room-art.mts). Everything is loaded before the
// room opens; a file that will not load rejects, and there is no room.
//
// Each picture is decoded away from the main thread and then kept as canvases:
// an <img> may be decoded again, on the main thread, when it is first drawn.
import {
  ROOM_PROPS,
  cutRoomPlate,
  parseHeroManifest,
  type RoomArt,
  type RoomPicture,
  type RoomProp,
} from '@sparkade/archetypes';
import art from './art/art.json';
import glassUrl from './art/glass.webp';
import hallUrl from './art/hall.webp';
import propsUrl from './art/props.webp';
import robotUrl from './art/robot.webp';
import roomUrl from './art/room.webp';

async function decode(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Room art could not be loaded (HTTP ${response.status})`);
  return createImageBitmap(await response.blob());
}

async function load<T>(url: string, use: (picture: ImageBitmap) => T): Promise<T> {
  const picture = await decode(url);
  try {
    return use(picture);
  } finally {
    picture.close();
  }
}

/** One box of a picture as a canvas of its own. */
function cut(picture: ImageBitmap, x: number, y: number, w: number, h: number): RoomPicture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(picture, x, y, w, h, 0, 0, w, h);
  return { image: canvas, width: w, height: h };
}
const whole = (picture: ImageBitmap): RoomPicture =>
  cut(picture, 0, 0, picture.width, picture.height);
const plate = (image: ImageBitmap) =>
  cutRoomPlate({ image, width: image.width, height: image.height });

let loading: Promise<RoomArt> | null = null;

/** The room's art, loaded once and kept until it is released; a failed load is
 * tried again. */
export function loadRoomArt(): Promise<RoomArt> {
  loading ??= loadAll().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Let the art go: about 20 MB. A room that is open keeps what it has. */
export function releaseRoomArt(): void {
  loading = null;
}

async function loadAll(): Promise<RoomArt> {
  const [hall, room, glass, props, robot] = await Promise.all([
    load(hallUrl, plate),
    load(roomUrl, plate),
    load(glassUrl, whole),
    load(
      propsUrl,
      (sheet) =>
        Object.fromEntries(
          ROOM_PROPS.map((name) => {
            const { x, y, w, h } = art.props[name];
            return [name, cut(sheet, x, y, w, h)];
          }),
        ) as Record<RoomProp, RoomPicture>,
    ),
    // Not a canvas: the robot's run is measured from its pixels, and reading
    // them back from the GPU is slow.
    decode(robotUrl),
  ]);
  return {
    hall,
    room,
    glass: { ...glass, x: art.glass.x, y: art.glass.y },
    props,
    robot: { manifest: parseHeroManifest(art.robot), sheet: robot, scale: 1 },
  };
}
