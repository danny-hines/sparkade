// Loads the loading room's own painted art, which ships with the shell
// (made by scripts/loading-room-art.mts). Everything is loaded before the
// room opens; a file that will not load rejects, and there is no room.
import {
  ROOM_PROPS,
  cutRoomPlate,
  parseHeroManifest,
  type RoomArt,
  type RoomPicture,
  type RoomProp,
} from '@sparkade/archetypes';
import { cut, decode, loadPicture as load, whole } from './pictures';
import art from './art/art.json';
import glassUrl from './art/glass.webp';
import hallUrl from './art/hall.webp';
import propsUrl from './art/props.webp';
import robotUrl from './art/robot.webp';
import roomUrl from './art/room.webp';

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
