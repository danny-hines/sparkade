// A stored platformer2 game: its hero (manifest JSON + one flat sheet per
// scale) is written only through writePlatformer2Hero, only into platformer2
// games, and such a game validates as the platformer it plays as. Bundles from
// the cloud may never carry platformer2.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { archetypes, heroSheetSizeNeeded, toPlatformer2Spec } from '@sparkade/archetypes';
import { loadGolden } from '@sparkade/generation';
import {
  ARCHETYPE_IDS,
  ENGINE_VERSION,
  GENERATED_GAME_ASSET_FILES,
  PLATFORMER2_HERO_ROLES,
  SPEC_VERSION,
  type CloudGameBundle,
  type PlatformerSpec,
} from '@sparkade/shared';
import {
  GameAssetWorkspace,
  generatedAssetForFilename,
  generatedAssetNames,
  readGameAssetManifest,
  writePlatformer2Hero,
} from '../src/assets/manifest';
import { validateBundle } from '../src/cloud/generation-client';
import { diagnosticsForSpec } from '../src/pipeline/repair-analysis';
import { validateGameSchema } from '../src/pipeline/validate';
import { GameFiles } from '../src/storage/files';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-p2-'));
  dirs.push(dir);
  return dir;
};

/** A small valid manifest: 2 columns by 3 rows of 10x12 cells. */
const MANIFEST = {
  version: 1,
  id: 'test-hero',
  frame: { width: 10, height: 12, anchorX: 5, baseline: 11 },
  standingHeight: 10,
  scales: [1, 2],
  animations: {
    idle: { row: 0, frames: 1, frameMs: 1000, loop: true },
    run: { row: 1, frames: 2, frameMs: 80, loop: true },
    jump: { row: 2, frames: 2, frameMs: 200, loop: false },
  },
};

const png = (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 4, background: '#808080' } })
    .png()
    .toBuffer();

async function sheets(scales = [1, 2], short = false): Promise<Map<number, Buffer>> {
  const out = new Map<number, Buffer>();
  for (const scale of scales) {
    // heroSheetSizeNeeded reads only frame and animations.
    const size = heroSheetSizeNeeded(MANIFEST as never, scale);
    out.set(scale, await png(size.width - (short ? 1 : 0), size.height));
  }
  return out;
}

describe('writePlatformer2Hero', () => {
  it('writes each sheet and the manifest JSON under the hero roles, integrity-checked', async () => {
    const dir = tempDir();
    const entries = await writePlatformer2Hero(dir, 'platformer2', {
      manifest: MANIFEST,
      sheets: await sheets(),
    });
    expect(entries.map((e) => e.role).sort()).toEqual([...PLATFORMER2_HERO_ROLES].sort());
    const manifestEntry = entries.find((e) => e.role === 'platformer2HeroManifest')!;
    expect(manifestEntry).toMatchObject({
      filename: 'platformer2-hero.json',
      mimeType: 'application/json',
      width: 20,
      height: 36,
    });
    expect(entries.find((e) => e.role === 'platformer2HeroSheet2x')).toMatchObject({
      filename: 'platformer2-hero-sheet-2x.png',
      mimeType: 'image/png',
      width: 40,
      height: 72,
    });
    expect(JSON.parse(readFileSync(join(dir, 'platformer2-hero.json'), 'utf8')).id).toBe(
      'test-hero',
    );
    // Listed in the asset manifest and servable through the allowlist only.
    expect(readGameAssetManifest(dir)?.assets).toHaveLength(3);
    expect(generatedAssetNames(dir)).toEqual(
      new Set(PLATFORMER2_HERO_ROLES.map((role) => GENERATED_GAME_ASSET_FILES[role])),
    );
    expect(generatedAssetForFilename(dir, 'platformer2-hero.json')?.mimeType).toBe(
      'application/json',
    );
    // A truncated sheet is no longer served.
    const sheet = join(dir, 'platformer2-hero-sheet-1x.png');
    writeFileSync(sheet, readFileSync(sheet).subarray(0, 40));
    expect(generatedAssetForFilename(dir, 'platformer2-hero-sheet-1x.png')).toBeNull();
  });

  it('keeps other entries and replaces an earlier hero, dropping its unused scale', async () => {
    const dir = tempDir();
    const workspace = new GameAssetWorkspace(dir, 'muse-image-1.0');
    await workspace.store('keyArt', await png(8, 8), 'key-art-v1', 'a'.repeat(64));
    await workspace.storePlatformer2Hero('platformer2', {
      manifest: MANIFEST,
      sheets: await sheets(),
    });
    await workspace.storePlatformer2Hero('platformer2', {
      manifest: { ...MANIFEST, scales: [1] },
      sheets: await sheets([1]),
    });
    expect(
      readGameAssetManifest(dir)
        ?.assets.map((a) => a.role)
        .sort(),
    ).toEqual(['keyArt', 'platformer2HeroManifest', 'platformer2HeroSheet1x']);
    expect(existsSync(join(dir, 'platformer2-hero-sheet-2x.png'))).toBe(false);
  });

  it('refuses the hero roles for every other archetype, and through the generic store', async () => {
    for (const archetype of ARCHETYPE_IDS) {
      const dir = tempDir();
      await expect(
        writePlatformer2Hero(dir, archetype, { manifest: MANIFEST, sheets: await sheets() }),
      ).rejects.toThrow(`cannot be stored in a ${archetype} game`);
      expect(existsSync(join(dir, 'manifest.json'))).toBe(false);
    }
    const workspace = new GameAssetWorkspace(tempDir(), 'muse-image-1.0');
    for (const role of PLATFORMER2_HERO_ROLES)
      await expect(workspace.store(role, await png(8, 8), 'v1', 'a'.repeat(64))).rejects.toThrow(
        /storePlatformer2Hero/,
      );
  });

  it('checks the manifest, the scales and each sheet size before writing anything', async () => {
    const dir = tempDir();
    await expect(
      writePlatformer2Hero(dir, 'platformer2', {
        manifest: { ...MANIFEST, version: 2 },
        sheets: await sheets(),
      }),
    ).rejects.toThrow('Hero manifest: version must be 1');
    await expect(
      writePlatformer2Hero(dir, 'platformer2', { manifest: MANIFEST, sheets: await sheets([1]) }),
    ).rejects.toThrow('sheets given for scales [1] but the manifest lists [1, 2]');
    await expect(
      writePlatformer2Hero(dir, 'platformer2', {
        manifest: MANIFEST,
        sheets: await sheets([1, 2], true),
      }),
    ).rejects.toThrow(
      'Hero sheet platformer2-hero-sheet-1x.png is 19x36 but hero test-hero at scale 1 needs at least 20x36',
    );
    await expect(
      writePlatformer2Hero(dir, 'platformer2', {
        manifest: { ...MANIFEST, scales: [3] },
        sheets: new Map([[3, await png(60, 108)]]),
      }),
    ).rejects.toThrow('scale 3 has no stored sheet role');
    await expect(
      writePlatformer2Hero(dir, 'platformer2', {
        manifest: { ...MANIFEST, scales: [1] },
        sheets: new Map([[1, Buffer.from('not a png')]]),
      }),
    ).rejects.toThrow('not a decodable PNG');
    expect(existsSync(join(dir, 'manifest.json'))).toBe(false);
  });
});

describe('publishing a game with hero roles', () => {
  async function staged(files: GameFiles, jobId: string, archetype: string): Promise<void> {
    const staging = files.stagingFor(jobId);
    mkdirSync(join(staging, 'assets'), { recursive: true });
    writeFileSync(join(staging, 'game.json'), JSON.stringify({ archetype }));
    // Written as platformer2, then the spec claims another archetype.
    await writePlatformer2Hero(join(staging, 'assets'), 'platformer2', {
      manifest: MANIFEST,
      sheets: await sheets(),
    });
  }

  it('publishes them in a platformer2 game and refuses them in any other', async () => {
    const files = new GameFiles(tempDir());
    await staged(files, 'job-ok', 'platformer2');
    files.publish('job-ok', 'game-ok');
    expect(existsSync(join(files.gameDir('game-ok'), 'assets', 'platformer2-hero.json'))).toBe(
      true,
    );
    await staged(files, 'job-bad', 'platformer');
    expect(() => files.publish('job-bad', 'game-bad')).toThrow(
      'cannot be stored in a platformer game',
    );
    expect(existsSync(files.gameDir('game-bad'))).toBe(false);
  });
});

describe('platformer2 game spec', () => {
  const spec = toPlatformer2Spec(loadGolden('platformer') as PlatformerSpec);

  it('validates against the platformer schema and lint', () => {
    expect(validateGameSchema('platformer2', spec)).toEqual([]);
    expect(diagnosticsForSpec(spec)).toEqual(diagnosticsForSpec(loadGolden('platformer')));
    expect(validateGameSchema('platformer2', { ...spec, archetype: 'platformer' })).toEqual([
      expect.objectContaining({ path: '/archetype' }),
    ]);
    expect(validateGameSchema('platformer2', { ...spec, levels: 'x' })).not.toEqual([]);
  });
});

describe('cloud bundles', () => {
  const bundle = (archetype: string, assets: unknown[] = []) =>
    ({
      meta: {
        id: 'g-test',
        status: 'ready',
        engineVersion: ENGINE_VERSION,
        archetypeVersion: archetypes.platformer.version,
        specVersion: SPEC_VERSION,
        archetype,
      },
      spec: { ...loadGolden('platformer'), archetype },
      manifest: { version: 1, assets },
    }) as unknown as CloudGameBundle;

  it('accepts a platformer2 bundle, and no type the engine cannot run', () => {
    expect(() => validateBundle(bundle('platformer'), 'g-test')).not.toThrow();
    expect(() => validateBundle(bundle('platformer2'), 'g-test')).not.toThrow();
    expect(() => validateBundle(bundle('shooter2'), 'g-test')).toThrow(
      'This game requires a cabinet update before installation.',
    );
  });

  it("keeps a platformer2 bundle's hero files", async () => {
    const dir = tempDir();
    await writePlatformer2Hero(dir, 'platformer2', {
      manifest: MANIFEST,
      sheets: await sheets(),
    });
    const assets = readGameAssetManifest(dir)!.assets;
    expect(validateBundle(bundle('platformer2', assets), 'g-test').manifest.assets).toEqual(assets);
  });

  it('refuses hero roles in a bundle of another archetype', async () => {
    const dir = tempDir();
    await writePlatformer2Hero(dir, 'platformer2', {
      manifest: MANIFEST,
      sheets: await sheets(),
    });
    const assets = readGameAssetManifest(dir)!.assets;
    expect(() => validateBundle(bundle('platformer', assets), 'g-test')).toThrow(
      'Invalid generated asset manifest',
    );
  });
});
