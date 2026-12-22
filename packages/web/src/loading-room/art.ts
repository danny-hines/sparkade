// Loads the loading room's own painted art, which ships with the shell
// (made by scripts/loading-room-art.mts). Everything is loaded before the
// room opens; a file that will not load rejects, and there is no room.
import {
  ROOM_PROPS,
  loadHeroImage,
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

const picture = async (url: string): Promise<RoomPicture> => {
  const image = (await loadHeroImage(url)) as HTMLImageElement;
  return { image, width: image.width, height: image.height };
};

let loading: Promise<RoomArt> | null = null;

/** The room's art, loaded once and kept; a failed load is tried again. */
export function loadRoomArt(): Promise<RoomArt> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load(): Promise<RoomArt> {
  const [hall, room, glass, sheet, robot] = await Promise.all(
    [hallUrl, roomUrl, glassUrl, propsUrl, robotUrl].map(picture),
  );
  const props = Object.fromEntries(
    ROOM_PROPS.map((name) => {
      const { x, y, w, h } = art.props[name];
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d')!.drawImage(sheet!.image, x, y, w, h, 0, 0, w, h);
      return [name, { image: canvas, width: w, height: h }];
    }),
  ) as Record<RoomProp, RoomPicture>;
  return {
    hall: hall!,
    room: room!,
    glass: { ...glass!, x: art.glass.x, y: art.glass.y },
    props,
    robot: { manifest: parseHeroManifest(art.robot), sheet: robot!.image, scale: 1 },
  };
}
