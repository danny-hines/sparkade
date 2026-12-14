#!/usr/bin/env tsx
// Writes a copy of a stored platformer2 game whose level 1 is a hand-shaped
// level drawn from a painting (see scripts/level-paint-lab.mts), with no model
// calls. Everything else (hero, backdrops, enemies, music, levels 2 and 3, the
// boss) is the source game's. It goes through staging and the atomic publish
// like a generated game, gets its database row, and the game id is printed.
//
//   npx tsx scripts/platformer2-painted-game.mts --data <dir> --from <game dir>
//       --tiles <level.txt> --terrain <layer.png> --title "..."
//
// --tiles is the level's rows of `.` `#` `=` (the lab's guides/<shape>.txt);
// --terrain is a transparent PNG of that whole level at a whole number of
// pixels a tile. Proof only: the spec is checked against the platformer schema
// and lint first and the script stops on any problem.
import { randomBytes } from 'node:crypto';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { platformer2 } from '@sparkade/archetypes';
import {
  ENGINE_VERSION,
  mechanicalFingerprint,
  type GameMetaFile,
  type GameSpec,
  type Platformer2Spec,
  type PlatformerEntity,
} from '@sparkade/shared';
import { GameAssetWorkspace, sha256 } from '../packages/server/src/assets/manifest';
import { diagnosticsForSpec } from '../packages/server/src/pipeline/repair-analysis';
import { Db } from '../packages/server/src/storage/db';
import { GameFiles } from '../packages/server/src/storage/files';
import { nowIso } from '../packages/server/src/util';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const data = arg('data') && resolve(arg('data')!);
const from = arg('from') && resolve(arg('from')!);
const tilesFile = arg('tiles') && resolve(arg('tiles')!);
const terrainFile = arg('terrain') && resolve(arg('terrain')!);
if (!data || !from || !tilesFile || !terrainFile) {
  console.error(
    'Usage: npx tsx scripts/platformer2-painted-game.mts --data <dir> --from <game dir> --tiles <level.txt> --terrain <layer.png> [--title "..."]',
  );
  process.exit(2);
}

const source = JSON.parse(readFileSync(join(from, 'game.json'), 'utf8')) as Platformer2Spec;
const sourceMeta = JSON.parse(readFileSync(join(from, 'meta.json'), 'utf8')) as GameMetaFile;
if ((source.archetype as string) !== 'platformer2')
  throw new Error('--from is not a platformer2 game');

// The level: the given rows, with a hazard along the bottom of every pit (a
// column with no ground), a checkpoint, and things to do on the way.
const rows = readFileSync(tilesFile, 'utf8').trim().split('\n');
const cols = rows[0]!.length;
if (rows.some((row) => row.length !== cols)) throw new Error('--tiles rows differ in length');
const cells = rows.map((row) => [...row]);
/** The row of the highest ground in a column, or the row count for a pit. */
const groundTop = (x: number) => {
  let top = cells.length;
  // The ground is the solid run that reaches the bottom row.
  for (let y = cells.length - 1; y >= 0 && cells[y]![x] === '#'; y--) top = y;
  return top;
};
for (let x = 0; x < cols; x++) if (groundTop(x) === cells.length) cells.at(-1)![x] = '!';
const on = (x: number) => ({ x, y: groundTop(x) - 1 });
const checkpointAt = on(Math.floor(cols / 2));
cells[checkpointAt.y]![checkpointAt.x] = 'C';

const walker = source.levels[0]!.entities.find((e) => e.type === 'walker');
const entities: PlatformerEntity[] = [];
const coin = (x: number, y: number) => entities.push({ type: 'coin', x, y });
// Coins one row above every floating platform and island top.
cells.forEach((row, y) =>
  row.forEach((ch, x) => {
    const floating = ch === '=' || (ch === '#' && y < groundTop(x) && cells[y - 1]?.[x] !== '#');
    if (floating && y > 0 && cells[y - 1]![x] === '.' && x % 2 === 0) coin(x, y - 1);
  }),
);
for (const x of [18, 20, 22, 38, 40])
  if (x < cols && groundTop(x) < cells.length) coin(on(x).x, on(x).y);
if (walker)
  for (const x of [20, 38])
    if (x < cols && groundTop(x) < cells.length) entities.push({ ...walker, ...on(x) });
// Every ability the game grants keeps one pickup on the way.
for (const [i, powerup] of source.levels
  .flatMap((level) => level.entities)
  .filter((e) => e.type === 'powerup')
  .filter((e, at, all) => all.findIndex((o) => o.props?.kind === e.props?.kind) === at)
  .entries())
  entities.push({ ...powerup, ...on(Math.min(cols - 6, 17 + i * 10)) });

// --platform x,y,dx: a moving platform, for a gap the shape leaves too wide
// or too low to jump (the painting cannot be changed after the fact).
const bridge = arg('platform')?.split(',').map(Number);
if (bridge?.length === 3)
  entities.push({
    type: 'movingPlatform',
    x: bridge[0]!,
    y: bridge[1]!,
    props: { dx: bridge[2]!, dy: 0, periodMs: 3200 },
  });

const title = arg('title') ?? `${source.meta.title} (painted level)`;
const spec: Platformer2Spec = {
  ...source,
  meta: { ...source.meta, title },
  levels: [
    {
      name: source.levels[0]!.name,
      musicSong: source.levels[0]!.musicSong,
      tiles: cells.map((row) => row.join('')),
      legend: { '#': 'solid', '=': 'platform', '!': 'hazard', C: 'checkpoint' },
      entities,
      playerSpawn: on(2),
      exit: on(cols - 3),
    },
    ...source.levels.slice(1),
  ],
};
// A hand-shaped level has no encounter route to compile it from, which the
// stored-game check requires of a game with encounters; that one finding is
// expected for level 1 and nothing else is let through.
const check = () =>
  diagnosticsForSpec(spec).filter(
    (p) => !(p.code === 'PLAT_ENCOUNTER_MISSING' && p.path === '/levels/0'),
  );
// A pickup the check finds out of reach (a platform too high to jump to) is
// left out rather than moved.
let problems = check();
const outOfReach = problems
  .filter((p) => p.code === 'PLAT_ENTITY_UNREACHABLE')
  .map((p) => Number(/^\/levels\/0\/entities\/(\d+)$/.exec(p.path)?.[1]))
  .filter(Number.isInteger);
if (outOfReach.length && outOfReach.length < entities.length) {
  spec.levels[0]!.entities = entities.filter((_, i) => !outOfReach.includes(i));
  problems = check();
}
if (problems.length) {
  for (const p of problems) console.error(`[${p.code}] ${p.path}: ${p.message}`);
  throw new Error('The painted-level spec does not validate');
}

const terrain = readFileSync(terrainFile);
const size = await sharp(terrain).metadata();
const pixelsPerTile = (size.height ?? 0) / cells.length;
if (!Number.isInteger(pixelsPerTile) || size.width !== cols * pixelsPerTile)
  throw new Error(
    `--terrain is ${size.width}x${size.height}, not a ${cols}x${cells.length} level at whole pixels a tile`,
  );

const gameId = `g-${randomBytes(5).toString('hex')}`;
const jobId = `painted-${gameId}`;
const files = new GameFiles(data);
const db = new Db(data);
try {
  const staging = files.stagingFor(jobId);
  const assetsDir = join(staging, 'assets');
  cpSync(join(from, 'assets'), assetsDir, { recursive: true });
  await new GameAssetWorkspace(assetsDir, 'hand-authored').storePlatformer2Terrain(
    spec.archetype,
    0,
    terrain,
    'level-paint-lab',
    sha256(terrainFile),
  );
  const asPlatformer: GameSpec = { ...spec, archetype: 'platformer' };
  writeFileSync(join(staging, 'game.json'), JSON.stringify(spec, null, 1));
  writeFileSync(
    join(staging, 'mechanics.json'),
    JSON.stringify(mechanicalFingerprint(asPlatformer), null, 2),
  );
  const meta: GameMetaFile = {
    ...sourceMeta,
    id: gameId,
    status: 'ready',
    createdAt: nowIso(),
    engineVersion: ENGINE_VERSION,
    archetypeVersion: platformer2.version,
    title,
    sourcePrompt: `Copy of ${sourceMeta.id} with a hand-shaped, painted level 1 (${pixelsPerTile} pixels a tile)`,
    sourceKind: 'preset',
    model: 'hand-authored',
    provider: 'none',
    costUsd: 0,
    costBreakdown: [],
    priceSnapshot: {},
  };
  writeFileSync(join(staging, 'meta.json'), JSON.stringify(meta, null, 2));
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
console.log(`${gameId} (${pixelsPerTile} pixels a tile)`);
