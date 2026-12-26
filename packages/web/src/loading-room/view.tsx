// The workshop: the loading room of a painted platformer. A playable lab
// level, with the player's own hero as soon as it is made.
import type { ComponentChildren } from 'preact';
import { createLoadingRoom } from '@sparkade/archetypes';
import type { Platformer2Spec } from '@sparkade/shared';
import type { AssetFileName } from '../api';
import { shellInput } from '../shell-input';
import { loadRoomArt, releaseRoomArt } from './art';
import { createLoadingRoomFeed } from './controller';
import { RoomStage, type OpenRoom, type OpenRoomOptions, type RoomViewProps } from './stage';

const loadHeroCode = () => import('../platformer2-hero');

/** Everything the room waits for before it opens (./prepare.ts). */
export async function prepareRoom(): Promise<void> {
  await Promise.all([loadRoomArt(), loadHeroCode()]);
  await shellInput.uiSfx.bakeInBackground();
}

export { releaseRoomArt as releaseRoom };

export async function openRoom({
  gameId,
  assetUrl,
  onEnter,
  select,
}: OpenRoomOptions): Promise<OpenRoom> {
  const [art, { loadStoredPlatformer2Hero }] = await Promise.all([loadRoomArt(), loadHeroCode()]);
  const room = createLoadingRoom({ art, onEnter, ...(select ? { select } : {}) });
  return {
    room,
    spec: room.spec,
    archetype: room.archetype,
    likeness: room.likeness,
    catchUp: () => room.state.catchUp(),
    feed: createLoadingRoomFeed({
      room,
      assetUrl,
      loadHero: async () => {
        const hero = await loadStoredPlatformer2Hero(
          gameId,
          room.spec as unknown as Platformer2Spec,
          (filename: AssetFileName) => assetUrl(filename),
        );
        // Unpacked now: an <img> would be at the change, in front of the player.
        return { ...hero, sheet: await createImageBitmap(await hero.sheet) };
      },
    }),
  };
}

export default function LoadingRoomView(props: RoomViewProps): ComponentChildren {
  return <RoomStage {...props} openRoom={openRoom} />;
}
