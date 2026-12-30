// A finished website game's files are stored one by one beside the whole game, so
// that a cover or a level is read without the other sixty. No database: the one
// row they are found by is given.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const context = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  blobs: new Map<string, unknown>(),
  read: [] as string[],
}));
vi.mock('../lib/db', () => ({ getSql: () => async () => (context.row ? [context.row] : []) }));
vi.mock('../lib/arcade', async (original) => ({
  ...(await original<typeof import('../lib/arcade')>()),
  ensureArcadeSchema: async () => {},
}));
vi.mock('../lib/admin-auth', () => ({ getAdminIdentity: async () => null }));
vi.mock('../lib/generation/storage', () => {
  const readOptionalPrivate = async (path: string) => {
    context.read.push(path);
    return structuredClone(context.blobs.get(path) ?? null);
  };
  return { readOptionalPrivate, readPrivate: readOptionalPrivate, writePrivate: vi.fn() };
});

import { GET } from '../app/api/games/[id]/assets/[filename]/route';
import { readWebsiteFile } from '../lib/website-generation';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const STORE = 'https://store.example/jobs/j-1/final';
const LEVEL = Buffer.from('a painted level').toString('base64');
const game = {
  bundle: { manifest: { assets: [{ filename: 'level-1.webp', mimeType: 'image/webp' }] } },
  files: { 'level-1.webp': LEVEL },
};
const alone = { mimeType: 'image/webp', sha256: sha256(LEVEL), data: LEVEL };

beforeEach(() => {
  context.read.length = 0;
  context.blobs = new Map<string, unknown>([
    [`${STORE}/v1.json`, game],
    [`${STORE}/v1/level-1.webp.json`, alone],
  ]);
  context.row = {
    owner_id: 'link:a',
    moderation: 'approved',
    deleted_at: null,
    private_bundle: `${STORE}/v1.json`,
    version_hash: sha256(JSON.stringify(game)),
    assets_json: { 'level-1.webp': '/api/games/g/assets/level-1.webp' },
  };
});

describe('a file of a finished website game', () => {
  it('is read alone', async () => {
    const file = await readWebsiteFile('g', 'level-1.webp');
    expect(file).toEqual({ mimeType: 'image/webp', bytes: Buffer.from('a painted level') });
    expect(context.read).toEqual([`${STORE}/v1/level-1.webp.json`]);
  });

  it('is found in the whole of a game from before files were stored alone', async () => {
    context.blobs.delete(`${STORE}/v1/level-1.webp.json`);
    expect((await readWebsiteFile('g', 'level-1.webp'))?.bytes.toString()).toBe('a painted level');
    expect(context.read.at(-1)).toBe(`${STORE}/v1.json`);
  });

  it('is nothing for a name the game does not have, without a read', async () => {
    for (const name of ['level-9.webp', '../v1', 'toString', ''])
      expect(await readWebsiteFile('g', name)).toBeNull();
    context.row = null;
    expect(await readWebsiteFile('g', 'level-1.webp')).toBeNull();
    expect(context.read).toEqual([]);
  });

  it('is refused when what is stored is not what was written', async () => {
    context.blobs.set(`${STORE}/v1/level-1.webp.json`, { ...alone, data: 'dGFtcGVyZWQ=' });
    await expect(readWebsiteFile('g', 'level-1.webp')).rejects.toThrow('integrity');
  });

  it('is sent whole and never kept, and only while the game may be seen', async () => {
    const get = () =>
      GET(new Request('https://sparkade.dev/x'), {
        params: Promise.resolve({ id: 'g', filename: 'level-1.webp' }),
      });
    const sent = await get();
    expect(sent.status).toBe(200);
    expect(Object.fromEntries(sent.headers)).toMatchObject({
      'content-type': 'image/webp',
      'content-length': '15',
      'cache-control': 'private, no-store',
    });
    expect(await sent.text()).toBe('a painted level');
    context.row = { ...context.row, moderation: 'rejected' };
    expect((await get()).status).toBe(404);
    context.row = { ...context.row, moderation: 'approved', deleted_at: new Date() };
    expect((await get()).status).toBe(404);
  });
});
