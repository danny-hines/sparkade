// The gym: the waiting room of a painted fight. The player spars with weak
// robots, as one themself, until their own fighter is painted.
import type { ComponentChildren } from 'preact';
import { createGym } from '@sparkade/archetypes';
import {
  RoomStage,
  type OpenRoom,
  type OpenRoomOptions,
  type RoomViewProps,
} from '../loading-room/stage';
import { addVoice } from '../fight-sounds/load';
import { shellInput } from '../shell-input';
import { loadGymArt, releaseGymArt } from './art';
import { createGymFeed } from './controller';

/** Everything the gym waits for before it opens (../loading-room/prepare.ts). */
export async function prepareRoom(): Promise<void> {
  await loadGymArt();
  await shellInput.uiSfx.bakeInBackground();
}

export { releaseGymArt as releaseRoom };

export async function openRoom({
  assetUrl,
  onEnter,
  select,
}: Omit<OpenRoomOptions, 'gameId'>): Promise<OpenRoom> {
  const art = await loadGymArt();
  const room = createGym({ art, onEnter, ...(select ? { select } : {}) });
  const feed = createGymFeed({
    room: {
      ...room,
      showFighter(fighter) {
        if (art.sounds && fighter.voice) void addVoice(art.sounds, fighter.voice);
        room.showFighter(fighter);
      },
    },
    assetUrl,
  });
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

export default function GymView(props: RoomViewProps): ComponentChildren {
  return <RoomStage {...props} openRoom={openRoom} />;
}
