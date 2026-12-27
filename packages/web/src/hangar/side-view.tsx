// The hangar of a painted horizontal shooter: the same room, with the ship
// across the pad and a practice flight that goes to the right.
import type { ComponentChildren } from 'preact';
import { createHangar } from '@sparkade/archetypes';
import {
  RoomStage,
  type OpenRoom,
  type OpenRoomOptions,
  type RoomViewProps,
} from '../loading-room/stage';
import { shellInput } from '../shell-input';
import { loadSideHangarArt, releaseSideHangarArt } from './art';
import { openHangar } from './view';

/** Everything the hangar waits for before it opens (../loading-room/prepare.ts). */
export async function prepareRoom(): Promise<void> {
  await loadSideHangarArt();
  await shellInput.uiSfx.bakeInBackground();
}

export { releaseSideHangarArt as releaseRoom };

export async function openRoom({
  assetUrl,
  onEnter,
  select,
}: Omit<OpenRoomOptions, 'gameId'>): Promise<OpenRoom> {
  const art = await loadSideHangarArt();
  return openHangar(
    createHangar({ view: 'side', art, onEnter, ...(select ? { select } : {}) }),
    assetUrl,
  );
}

export default function SideHangarView(props: RoomViewProps): ComponentChildren {
  return <RoomStage {...props} openRoom={openRoom} />;
}
