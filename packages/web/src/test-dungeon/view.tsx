// The test dungeon: the waiting room of a painted adventure. The player walks
// four rooms of the workshop as a robot, by the game's own rules, while the game
// is painted and takes the workshop's place.
import type { ComponentChildren } from 'preact';
import { createTestDungeon } from '@sparkade/archetypes';
import {
  RoomStage,
  type OpenRoom,
  type OpenRoomOptions,
  type RoomViewProps,
} from '../loading-room/stage';
import { shellInput } from '../shell-input';
import { loadDungeonArt, releaseDungeonArt, takeDungeonArt } from './art';
import { createDungeonFeed, dungeonIdea } from './controller';

/** Everything the dungeon waits for before it opens (../loading-room/prepare.ts);
 * the blueprint comes when it is known that there are two worlds. */
export async function prepareRoom(): Promise<void> {
  await loadDungeonArt();
  await shellInput.uiSfx.bakeInBackground();
}

export { releaseDungeonArt as releaseRoom };

export async function openRoom({
  events,
  assetUrl,
  onEnter,
  select,
}: Omit<OpenRoomOptions, 'gameId'>): Promise<OpenRoom> {
  const idea = dungeonIdea(events);
  const art = await takeDungeonArt(idea);
  const room = createTestDungeon({ art, idea, onEnter, ...(select ? { select } : {}) });
  const feed = createDungeonFeed({ room, idea, assetUrl });
  return {
    room,
    spec: room.spec,
    archetype: room.archetype,
    catchUp: () => room.state.catchUp(),
    feed: {
      ...feed,
      dispose() {
        feed.dispose();
        room.close();
      },
    },
  };
}

export default function TestDungeonView(props: RoomViewProps): ComponentChildren {
  return <RoomStage {...props} openRoom={openRoom} />;
}
