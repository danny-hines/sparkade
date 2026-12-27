// Lays the game's track and land, and draws its race maps, off the main thread:
// on a Pi 3 these take seconds, and the player is driving.
import {
  buffersOf,
  layRoomLand,
  raceMap,
  type LandAsk,
  type MapAsk,
} from '@sparkade/archetypes/test-track-land';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ id: number; ask: LandAsk | MapAsk }>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = ({ data: { id, ask } }) => {
  try {
    if (ask.what === 'map') scope.postMessage({ id, made: raceMap(ask) });
    else {
      const made = layRoomLand(ask);
      scope.postMessage({ id, made }, buffersOf(made));
    }
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
