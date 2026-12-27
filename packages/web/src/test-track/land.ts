// Asks the worker (./land.worker.ts) for the game's land and its race maps.
// Where there is no worker it is all done here: the drive stops for a moment.
import type { layRoomLand, LandAsk, MapAsk, RaceMap } from '@sparkade/archetypes';

type Land = ReturnType<typeof layRoomLand>;
export interface LandMaker {
  land(ask: LandAsk): Promise<Land>;
  map(ask: Omit<MapAsk, 'what'>): Promise<RaceMap>;
  dispose(): void;
}

export function landMaker(): LandMaker {
  const waiting = new Map<
    number,
    { ask: LandAsk | MapAsk; done(made: unknown): void; failed(cause: unknown): void }
  >();
  let next = 0;
  let worker: Worker | null = null;
  const here = async (ask: LandAsk | MapAsk): Promise<unknown> => {
    const { layRoomLand, raceMap } = await import('@sparkade/archetypes');
    return ask.what === 'map' ? raceMap(ask) : layRoomLand(ask);
  };
  const withoutWorker = () => {
    worker?.terminate();
    worker = null;
    for (const { ask, done, failed } of waiting.values()) here(ask).then(done, failed);
    waiting.clear();
  };
  try {
    worker = new Worker(new URL('./land.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; made?: unknown; error?: string }>) => {
      const one = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error === undefined) one?.done(data.made);
      else one?.failed(new Error(data.error));
    };
    worker.onerror = (event) => {
      console.warn('[test-track] no worker, laying the land here', event.message);
      withoutWorker();
    };
  } catch {
    worker = null;
  }
  const make = <T>(ask: LandAsk | MapAsk): Promise<T> =>
    worker
      ? new Promise<T>((done, failed) => {
          const id = next++;
          waiting.set(id, { ask, done: done as (made: unknown) => void, failed });
          worker!.postMessage({ id, ask });
        })
      : (here(ask) as Promise<T>);
  return {
    land: (ask) => make<Land>(ask),
    map: (ask) => make<RaceMap>({ what: 'map', ...ask }),
    dispose() {
      worker?.terminate();
      worker = null;
      waiting.clear();
    },
  };
}
