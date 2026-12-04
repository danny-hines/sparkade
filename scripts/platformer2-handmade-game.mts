#!/usr/bin/env tsx
// Writes a complete, ready platformer2 game into a data folder with no model
// calls: the golden platformer's spec and non-player art, with the built-in
// plain-head mannequin as the game's own hero (written through
// writePlatformer2Hero, the function the generation step uses) and none of the
// golden's generated player poses. It goes through staging and the atomic
// publish like a generated game, gets its database row, and the game id is
// printed. A running server sees it at once (the row is in its database).
//
//   npx tsx scripts/platformer2-handmade-game.mts --data <dir>
//
// Proof only: it checks the spec against the platformer schema and lint first
// and stops on any problem.
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BUILTIN_PLAIN_HERO, platformer2, toPlatformer2Spec } from '@sparkade/archetypes';
import { loadGolden } from '@sparkade/generation';
import {
  ENGINE_VERSION,
  mechanicalFingerprint,
  type GameMetaFile,
  type GameSpec,
  type PlatformerSpec,
} from '@sparkade/shared';
import { GameAssetWorkspace, writePlatformer2Hero } from '../packages/server/src/assets/manifest';
import { PLATFORMER_PLAYER_ROLES } from '../packages/server/src/pipeline/platformer2-hero';
import { diagnosticsForSpec } from '../packages/server/src/pipeline/repair-analysis';
import { Db } from '../packages/server/src/storage/db';
import { GameFiles } from '../packages/server/src/storage/files';
import { nowIso, repoRoot } from '../packages/server/src/util';

const i = process.argv.indexOf('--data');
const dataArg = i < 0 ? undefined : process.argv[i + 1];
if (!dataArg) {
  console.error('Usage: npx tsx scripts/platformer2-handmade-game.mts --data <dir>');
  process.exit(2);
}
const data = resolve(dataArg);

const golden = loadGolden('platformer') as PlatformerSpec;
const spec = toPlatformer2Spec({
  ...golden,
  meta: { ...golden.meta, title: 'Mannequin Trial' },
});
// The full stored-game check: platformer schema (archetype aside), security
// scan, sprite checks and the platformer's lint.
const problems = diagnosticsForSpec(spec);
if (problems.length) {
  for (const p of problems) console.error(`[${p.code}] ${p.path}: ${p.message}`);
  throw new Error('The hand-made platformer2 spec does not validate');
}

const gameId = `g-${randomBytes(5).toString('hex')}`;
const jobId = `handmade-${gameId}`;
const files = new GameFiles(data);
const db = new Db(data);
try {
  const staging = files.stagingFor(jobId);
  const assetsDir = join(staging, 'assets');
  // The golden platformer's art (backdrops, enemies, props, story...)...
  const goldenAssets = join(
    repoRoot(),
    'packages',
    'generation',
    'golden',
    'golden-platformer.assets',
  );
  if (existsSync(goldenAssets)) cpSync(goldenAssets, assetsDir, { recursive: true });
  // ...without the golden platformer's generated player poses: a stored
  // platformer2 game carries only its hero roles plus the non-player art.
  await new GameAssetWorkspace(assetsDir, 'golden').discard(PLATFORMER_PLAYER_ROLES);
  // ...and the hero, as the game's own assets.
  const [, base64] = BUILTIN_PLAIN_HERO.sheetDataUrl.split(',');
  await writePlatformer2Hero(
    assetsDir,
    spec.archetype,
    {
      manifest: BUILTIN_PLAIN_HERO.manifest,
      sheets: new Map([[1, Buffer.from(base64!, 'base64')]]),
      promptVersion: 'handmade-builtin-mannequin',
    },
    'builtin-mannequin',
  );

  // The same files generation writes before publishing.
  const asPlatformer: GameSpec = { ...spec, archetype: 'platformer' };
  writeFileSync(join(staging, 'game.json'), JSON.stringify(spec, null, 1));
  writeFileSync(
    join(staging, 'mechanics.json'),
    JSON.stringify(mechanicalFingerprint(asPlatformer), null, 2),
  );
  const meta: GameMetaFile = {
    id: gameId,
    status: 'ready',
    createdAt: nowIso(),
    // Stored games of this archetype are not in ArchetypeId on purpose.
    archetype: spec.archetype as GameMetaFile['archetype'],
    seed: spec.seed,
    engineVersion: ENGINE_VERSION,
    archetypeVersion: platformer2.version,
    specVersion: spec.specVersion,
    title: spec.meta.title,
    tagline: spec.meta.tagline,
    sourcePrompt: 'Hand-made platformer2 game (golden platformer, built-in mannequin hero)',
    sourceKind: 'preset',
    hadPhoto: false,
    model: 'hand-authored',
    provider: 'none',
    costUsd: 0,
    costBreakdown: [],
    priceSnapshot: {},
  };
  writeFileSync(join(staging, 'meta.json'), JSON.stringify(meta, null, 2));
  // Atomic publish (checks the hero roles belong to a platformer2 game).
  files.publish(jobId, gameId);
  db.upsertGame({
    id: gameId,
    title: meta.title,
    tagline: meta.tagline,
    archetype: meta.archetype,
    status: 'ready',
    createdAt: meta.createdAt,
    golden: false,
    jobId: null,
    costUsd: 0,
    cover: files.coverFor(asPlatformer, gameId),
    failure: null,
    engineVersion: meta.engineVersion,
    archetypeVersion: meta.archetypeVersion,
  });
} finally {
  db.close();
}
console.log(gameId);
