// Which recorded tracks a stored game plays, and what a painted fight does for
// a bout that has none. The files are stubs.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIGHTER2_MUSIC_ROLES, SHOOTER2_MUSIC_ROLES } from '@sparkade/shared';
import { loadRecordedMusic } from '../src/recorded-music';

afterEach(() => vi.unstubAllGlobals());

/** Every file's bytes are its own name. */
async function tracks(roles: readonly string[], refused?: RegExp) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      refused?.test(url) ? new Response('', { status: 404 }) : new Response(url),
    ),
  );
  const assets = Object.fromEntries(roles.map((role) => [role, true]));
  const made = await loadRecordedMusic('g-test', assets as never, (filename) => filename);
  return Object.fromEntries(
    Object.entries(made).map(([track, bytes]) => [track, new TextDecoder().decode(bytes)]),
  );
}
const { level1, level2, level3, boss } = FIGHTER2_MUSIC_ROLES;

describe('the recorded music of a stored game', () => {
  it('is every bout’s own when all were made', async () => {
    const all = await tracks([level1, level2, level3, boss]);
    expect(new Set(Object.values(all)).size).toBe(4);
  });

  it('is another bout’s where a painted fight has none, and never one shared buffer', async () => {
    const some = await tracks([level1, level2]);
    expect(some).toEqual({
      level1: 'fighter2-music-level-1.wav',
      level2: 'fighter2-music-level-2.wav',
      level3: 'fighter2-music-level-1.wav',
      boss: 'fighter2-music-level-2.wav',
    });
    const made = await loadRecordedMusic(
      'g-test',
      { [level1]: true } as never,
      (filename) => filename,
    );
    expect(new Set(Object.values(made)).size).toBe(4);
  });

  it('is left to the notes when nothing can be fetched, and in other games', async () => {
    expect(await tracks([level1, boss], /wav/)).toEqual({});
    expect(Object.keys(await tracks([SHOOTER2_MUSIC_ROLES.level1]))).toEqual(['level1']);
  });
});
