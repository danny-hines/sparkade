// A finished game's own events, played again at the pace they happened.
import type { GenerationFeedEvent } from '@sparkade/shared';

export interface FeedReplay {
  /** The events that are due by `seconds` into the replay, each given once. */
  due(seconds: number): GenerationFeedEvent[];
  /** How long the build took, in seconds, up to the game being playable. */
  readonly length: number;
}

export function createFeedReplay(events: readonly GenerationFeedEvent[]): FeedReplay {
  const time = (event: GenerationFeedEvent) => Date.parse(event.at);
  const sorted = [...events].sort((a, b) => time(a) - time(b) || a.id - b.id);
  const start = sorted.length ? time(sorted[0]!) : 0;
  const at = (event: GenerationFeedEvent) => (time(event) - start) / 1000;
  const complete = sorted.find((event) => event.kind === 'complete') ?? sorted[sorted.length - 1];
  let next = 0;
  return {
    length: complete ? at(complete) : 0,
    due(seconds) {
      const from = next;
      while (next < sorted.length && at(sorted[next]!) <= seconds) next++;
      return sorted.slice(from, next);
    },
  };
}
