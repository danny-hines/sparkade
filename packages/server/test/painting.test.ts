// Asking for a painting (pipeline/painting.ts) in the passes of a cloud job:
// what one pass has fetched and cut, the next does not fetch and cut again.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UnusablePaintingError } from '../src/assets/shooter2-raster';
import { ArtifactCache } from '../src/pipeline/artifact-cache';
import { PipelineSuspended } from '../src/pipeline/durable';
import { kept, oneTry, painted, type PaintAsk, type PaintKit } from '../src/pipeline/painting';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** A job of which `answered` paintings have come in. A pass is a new kit. */
function job(answered: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-painting-'));
  dirs.push(dir);
  const fetched: string[] = [];
  const notes: string[] = [];
  const pass = (attempt = 1): PaintKit => ({
    world: null,
    version: 'v1',
    model: 'mock',
    paint: async ({ role }) => {
      const painting = answered[role];
      if (painting === undefined) throw new PipelineSuspended();
      fetched.push(role);
      return Buffer.from(painting);
    },
    cache: new ArtifactCache(join(dir, 'art')),
    refusals: new ArtifactCache(join(dir, `refused-${attempt}`)),
    rethrow: (error) => {
      if (error instanceof PipelineSuspended) throw error;
    },
    note: (message) => notes.push(message),
  });
  return { answered, fetched, notes, pass };
}
const ship: PaintAsk = { role: 'ship', label: 'The ship', prompt: 'a ship', width: 8, height: 8 };
const cut = async (painting: Buffer) => {
  const words = painting.toString();
  if (words.startsWith('bad')) throw new UnusablePaintingError(`it is ${words}`);
  return words.toUpperCase();
};

describe('a painting over several passes', () => {
  it('is not fetched again to learn that it was refused', async () => {
    const { answered, fetched, notes, pass } = job({ ship: 'bad' });
    await expect(painted(pass(), ship, 2, cut)).rejects.toThrow(PipelineSuspended);
    await expect(painted(pass(), ship, 2, cut)).rejects.toThrow(PipelineSuspended);
    expect(fetched).toEqual(['ship']);
    // The build screen hears the same in every pass, and shows it once.
    expect(notes).toEqual(Array(2).fill('The ship: it is bad; painting it again'));

    answered['ship-try2'] = 'good';
    expect(await painted(pass(), ship, 2, cut)).toBe('GOOD');
    expect(await painted(pass(), ship, 2, cut)).toBe('GOOD');
    expect(fetched).toEqual(['ship', 'ship-try2']);
  });

  it('is asked for once more by a job that is tried again', async () => {
    const { answered, fetched, pass } = job({ ship: 'bad', 'ship-try2': 'bad too' });
    expect(await painted(pass(), ship, 2, cut)).toBeNull();
    expect(await painted(pass(), ship, 2, cut)).toBeNull();
    expect(fetched).toEqual(['ship', 'ship-try2']);
    answered.ship = 'good this time';
    expect(await painted(pass(2), ship, 2, cut)).toBe('GOOD THIS TIME');
  });

  it('is kept while the one it is compared with is still to come', async () => {
    const { answered, fetched, pass } = job({ ship: 'good' });
    const both = (kit: PaintKit) =>
      Promise.allSettled([oneTry(kit, ship, cut), oneTry(kit, { ...ship, role: 'other' }, cut)]);
    await both(pass());
    answered.other = 'better';
    expect(await both(pass())).toMatchObject([{ value: 'GOOD' }, { value: 'BETTER' }]);
    expect(fetched).toEqual(['ship', 'other']);
  });

  it('keeps what is made of it by what it is made of', async () => {
    const { pass } = job({});
    let made = 0;
    const make = async () => ++made;
    expect(await kept(pass(), 'guide', [Buffer.from('a')], make)).toBe(1);
    expect(await kept(pass(), 'guide', [Buffer.from('a')], make)).toBe(1);
    expect(await kept(pass(), 'guide', [Buffer.from('b')], make)).toBe(2);
    expect(await kept(pass(), 'other guide', [Buffer.from('a')], make)).toBe(3);
  });
});
