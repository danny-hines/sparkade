// A platformer2 game never leaves the kiosk: no website link is reserved for
// its job, a tracked job's finished platformer2 game is never uploaded, and
// publishing an existing one is refused.
import { describe, expect, it, vi } from 'vitest';
import type { GameSpec } from '@sparkade/shared';
import { PublicGamePublisher, publicGameRefusal } from '../src/cloud/public-games';
import { SseHub } from '../src/pipeline/sse';

const ok = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

function publisher(spec: Partial<GameSpec> | { archetype: 'platformer2' }, requested?: string) {
  const fetchImpl = vi.fn(async (input: string | URL | Request) =>
    String(input).endsWith('/api/kiosk/games') ? ok({ game: { id: '7kmp2qx' } }) : ok({}),
  ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  const hub = new SseHub();
  const db = {
    getGame: () => ({ title: 'Rooftop Run', status: 'ready' }) as never,
    getJob: () => (requested ? ({ requestedArchetype: requested } as never) : null),
  };
  return {
    hub,
    fetchImpl,
    publisher: new PublicGamePublisher(
      'https://sparkade.dev/',
      'secret-key',
      'Test Cabinet',
      db,
      hub,
      fetchImpl,
      () => ({ specVersion: 1, meta: { title: 'Rooftop Run' }, ...spec }) as GameSpec,
      () => [{ filename: 'platformer2-hero-sheet-1x.png', content: Buffer.from('png') }],
    ),
  };
}

describe('platformer2 and the website', () => {
  it('names the refusal for platformer2 jobs only', () => {
    expect(publicGameRefusal('platformer2')).toMatch(/stay on this cabinet/);
    expect(publicGameRefusal('platformer')).toBeNull();
    expect(publicGameRefusal(undefined)).toBeNull();
  });

  it('reserves no link for a platformer2 job, whatever the settings', async () => {
    const { publisher: p, fetchImpl } = publisher({ archetype: 'platformer2' }, 'platformer2');
    await expect(p.reserveAndTrack('j-p2', 'g-p2')).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('a tracked job whose stored game is platformer2 uploads nothing when done', async () => {
    const { publisher: p, fetchImpl, hub } = publisher({ archetype: 'platformer2' } as never);
    await p.reserveAndTrack('j-x', 'g-x');
    hub.emit({ type: 'done', jobId: 'j-x', gameId: 'g-x', elapsedMs: 1, costUsd: 0 });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    const [, patch] = fetchImpl.mock.calls[1]! as [string, RequestInit];
    const body = JSON.parse(String(patch.body));
    expect(body.status).toBe('failed');
    expect(body.spec).toBeUndefined();
    expect(body.assets).toBeUndefined();
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes('/assets/'))).toBe(false);
  });

  it('refuses to publish an existing platformer2 game', async () => {
    const { publisher: p, fetchImpl } = publisher({ archetype: 'platformer2' } as never);
    await expect(p.publishExisting('g-p2')).rejects.toThrow(
      /platformer2 games cannot be published/,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('still reserves a link for a platformer job', async () => {
    const { publisher: p } = publisher({ archetype: 'platformer' }, 'platformer');
    await expect(p.reserveAndTrack('j-p', 'g-p')).resolves.toMatchObject({ id: '7kmp2qx' });
  });
});
