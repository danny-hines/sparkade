// `npm run build` — production build:
//   1. web shell     → packages/web/dist          (browser bundle, served by Fastify)
//   2. server        → packages/server/dist       (single Node ESM bundle; native deps external)
//   3. cli           → packages/cli/dist          (single Node ESM bundle)
// Engine/archetypes/shared/generation are bundled into their consumers; prompts, golden and
// built-in games are read from the repo at runtime (the Pi runs from /opt/sparkade).
// All three are built beside the running ones and put in place together at the end
// (publish-build.mjs), so a build that fails or is cut off leaves a working cabinet.
import { chmodSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { run } from './proc.mjs';
import { NEXT_DIR, publishBuild } from './publish-build.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const packageDir = (name) => join(root, 'packages', name);
const build = (name) =>
  run('npx', ['vite', 'build', '--outDir', NEXT_DIR, '--emptyOutDir'], { cwd: packageDir(name) });

console.log('build 1/3: web shell');
await build('web');

console.log('build 2/3: server');
await build('server');

console.log('build 3/3: cli');
await build('cli');
// The CLI is symlinked to /usr/local/bin/sparkade and run directly, so it must
// stay executable across rebuilds — vite writes it 0644 (the shebang is in the
// vite banner). No-op on Windows; that's fine.
try {
  chmodSync(join(packageDir('cli'), NEXT_DIR, 'index.js'), 0o755);
} catch {
  /* non-fatal (e.g. dist missing on a partial build) */
}

publishBuild(packageDir('web'), 'index.html');
publishBuild(packageDir('server'), 'index.js');
publishBuild(packageDir('cli'), 'index.js');

console.log('build: done');
