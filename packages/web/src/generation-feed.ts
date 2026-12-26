import type { GenerationFeedEvent } from '@sparkade/shared';

/** Merge history and live SSE rows without duplicates, even when a row lands
 * between the initial HTTP request and EventSource subscription. */
export function mergeGenerationEvents(
  current: readonly GenerationFeedEvent[],
  incoming: readonly GenerationFeedEvent[],
): GenerationFeedEvent[] {
  const byId = new Map<number, GenerationFeedEvent>();
  for (const event of current) byId.set(event.id, event);
  for (const event of incoming) byId.set(event.id, event);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

export function isNearFeedBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): boolean {
  return scrollHeight - clientHeight - scrollTop <= 48;
}

/** What a finished asset is, from its filename: only a picture can be shown
 * as one. A V2 game also stores recorded music (WAV) and data about its
 * pictures (JSON), which are announced like any other asset. */
export type GenerationAssetKind = 'picture' | 'music' | 'data';
export function generationAssetKind(
  filename: string | null | undefined,
): GenerationAssetKind | null {
  if (!filename) return null;
  const name = filename.toLowerCase();
  if (name.endsWith('.png') || name.endsWith('.webp')) return 'picture';
  return name.endsWith('.wav') ? 'music' : 'data';
}

/** Small gameplay props do not need the full-width showcase used by hero,
 * enemy, arena, and backdrop art. */
export function isCompactGenerationAssetRole(role: string | null | undefined): boolean {
  return role?.startsWith('platformerProp') ?? false;
}
