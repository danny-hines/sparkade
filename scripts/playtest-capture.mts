#!/usr/bin/env tsx
// Headless capture of a game in the real engine: what a reviewer (a person or
// an agent) can look at to judge animation and movement without playing.
//
// Boots an isolated mock API and the dev shell on free ports, opens the dev
// playtest page, clears the how-to card, then takes over the game loop and
// advances it one fixed step at a time while holding the scripted buttons.
// Because the script, not the clock, drives every step, the same inputs give
// the same run every time.
//
//   npx tsx scripts/playtest-capture.mts --game golden-platformer \
//     --do "right:60,right+a:24,right:50,none:30" --out scratch/capture/run
//
// --do      Comma-separated beats, each "<buttons>:<steps>". Buttons are joined
//           with "+": up down left right a b x y l r start select, or none.
//           A step is 1/60 s.
// --game    Saved or golden game id. --query adds raw playtest parameters
//           instead, for example --query "arch=hshooter" or "style=tower".
// --every   Capture a frame every N steps (4 unless given).
// --crop    "hero" (default when the game exposes a player position) crops
//           each frame around the player; "full" keeps the whole screen.
// --box     Crop size in screen pixels, "WxH" (360x300 unless given).
// --trace   Comma-separated fields of the running game to record each step
//           (px,py,pvx,pvy,onGround,facing unless given).
// --settle  Steps to run with nothing held before the script starts (30).
// --cols    Frames per row in the filmstrip (8).
// --out     Output folder: filmstrip.png, frames/NNN.png, trace.json.
// --data    Data folder for the API. A fresh temporary one, which holds only
//           the golden games, unless given.
// --library Player body library the API may serve to the page (for
//           platformer2's library heroes, e.g. data/experiments/body-library).
//           None unless given, so only the built-in hero can load.
// --keep    Leave the servers running afterwards and print their addresses.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import sharp, { type OverlayOptions } from 'sharp';

const root = resolve(import.meta.dirname, '..');
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

const KEYS: Record<string, string> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  a: 'KeyX',
  b: 'KeyZ',
  x: 'KeyA',
  y: 'KeyS',
  l: 'KeyQ',
  r: 'KeyW',
  start: 'Enter',
  select: 'ShiftRight',
};

interface Beat {
  keys: string[];
  steps: number;
}
function parseBeats(text: string): Beat[] {
  return text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [buttons, count] = part.split(':');
      const steps = Number(count);
      if (!buttons || !Number.isInteger(steps) || steps < 1)
        throw new Error(`Bad beat "${part}": expected "<buttons>:<steps>"`);
      const keys = buttons
        .split('+')
        .filter((name) => name !== 'none')
        .map((name) => {
          const key = KEYS[name.toLowerCase()];
          if (!key) throw new Error(`Unknown button "${name}" in "${part}"`);
          return key;
        });
      return { keys, steps };
    });
}

const beats = parseBeats(arg('do') ?? 'none:60');
const every = Math.max(1, Number(arg('every') ?? 4));
const settle = Math.max(0, Number(arg('settle') ?? 30));
const cols = Math.max(1, Number(arg('cols') ?? 8));
const fields = (arg('trace') ?? 'px,py,pvx,pvy,onGround,facing').split(',').filter(Boolean);
const [boxW, boxH] = (arg('box') ?? '360x300').split('x').map(Number) as [number, number];
const out = resolve(arg('out') ?? join(root, 'scratch', 'capture', 'latest'));
const query = new URLSearchParams(arg('query') ?? '');
query.set('dev', 'playtest');
query.set('mute', '1');
if (arg('game')) query.set('game', arg('game')!);

const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => done(port));
    });
  });

const children: ChildProcess[] = [];
function launch(command: string, args: string[], cwd: string, env: Record<string, string>) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let log = '';
  child.stdout?.on('data', (chunk) => (log = (log + chunk).slice(-4000)));
  child.stderr?.on('data', (chunk) => (log = (log + chunk).slice(-4000)));
  children.push(child);
  return { child, log: () => log };
}
function stopAll(): void {
  for (const child of children) {
    if (child.pid === undefined || child.exitCode !== null) continue;
    try {
      // The whole group: npx starts the real process as a grandchild.
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
}
async function reachable(url: string, name: string, log: () => string): Promise<void> {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((done) => setTimeout(done, 400));
  }
  throw new Error(`${name} did not start at ${url}\n${log()}`);
}

const ownData = !arg('data');
const data = ownData ? mkdtempSync(join(tmpdir(), 'sparkade-capture-')) : resolve(arg('data')!);
let failed = false;
try {
  const apiPort = await freePort();
  const shellPort = await freePort();
  const api = launch('npx', ['tsx', 'packages/server/src/index.ts'], root, {
    SPARKADE_PROVIDER: 'mock',
    SPARKADE_DATA: data,
    SPARKADE_PORT: String(apiPort),
    SPARKADE_MOCK_FAST: '1',
    SPARKADE_BODY_LIBRARY: arg('library') ? resolve(arg('library')!) : '',
    // Strictly local: never publish to the live site or act as a kiosk.
    SPARKADE_PUBLIC_ORIGIN: '',
    SPARKADE_KIOSK_API_KEY: '',
  });
  const shell = launch(
    'npx',
    ['vite', '--host', '127.0.0.1', '--port', String(shellPort), '--strictPort'],
    join(root, 'packages', 'web'),
    { SPARKADE_API_TARGET: `http://127.0.0.1:${apiPort}` },
  );
  await reachable(`http://127.0.0.1:${apiPort}/api/system/info`, 'API', api.log);
  await reachable(`http://127.0.0.1:${shellPort}/`, 'Dev shell', shell.log);

  const browser = await chromium.launch({ args: ['--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1024, height: 600 } });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${shellPort}/?${query}`);
  await page
    .waitForFunction(() => !!(window as any).sparkadePlaytest?.instance, null, { timeout: 60_000 })
    .catch(async () => {
      const shown = await page
        .locator('body')
        .innerText()
        .catch(() => '');
      throw new Error(
        `The game did not start. ${errors.join(' | ')} ${shown.slice(0, 300)}`.trim(),
      );
    });

  // Clear the how-to card and any opening cards with the loop still running.
  const playing = () =>
    page.evaluate(() => {
      const host = (window as any).sparkadePlaytest;
      return host.state === 'game' && !host.engineCtx.cards.active;
    });
  for (let i = 0; i < 40 && !(await playing()); i++) {
    await page.keyboard.down('KeyX');
    await page.waitForTimeout(70);
    await page.keyboard.up('KeyX');
    await page.waitForTimeout(250);
  }
  if (!(await playing())) throw new Error('Could not get past the opening cards');

  // From here the script owns time.
  await page.evaluate(() => (window as any).sparkadePlaytest.loop.stop());
  const advance = (steps: number, capture: boolean) =>
    page.evaluate(
      ({ steps, capture, fields }) => {
        const host = (window as any).sparkadePlaytest;
        const rows: Record<string, unknown>[] = [];
        for (let i = 0; i < steps; i++) {
          host.loop.cb.update(1 / 60);
          const game = host.instance;
          rows.push(Object.fromEntries(fields.map((field: string) => [field, game[field]])));
        }
        if (!capture) return { rows, png: null, view: null };
        host.loop.cb.render();
        const canvas = document.querySelector('canvas') as HTMLCanvasElement;
        const game = host.instance;
        const camera = host.engineCtx.camera;
        const view =
          typeof game.px === 'number' && typeof game.py === 'number' && camera
            ? {
                // Player's middle as a share of the screen.
                x: (game.px + (game.playerW ?? 0) / 2 - camera.x) / (game.viewW ?? 512),
                y: (game.py + (game.playerH ?? 0) / 2 - camera.y) / (game.viewH ?? 300),
              }
            : null;
        return { rows, png: canvas.toDataURL('image/png'), view };
      },
      { steps, capture, fields },
    );

  await advance(settle, false);
  const held = new Set<string>();
  const trace: Record<string, unknown>[] = [];
  const frames: Buffer[] = [];
  let step = 0;
  const wantHero = (arg('crop') ?? 'hero') === 'hero';
  for (const beat of beats) {
    for (const key of [...held]) {
      if (beat.keys.includes(key)) continue;
      await page.keyboard.up(key);
      held.delete(key);
    }
    for (const key of beat.keys) {
      if (held.has(key)) continue;
      await page.keyboard.down(key);
      held.add(key);
    }
    let left = beat.steps;
    while (left > 0) {
      const chunk = Math.min(left, every - (step % every));
      const capture = (step + chunk) % every === 0;
      const result = await advance(chunk, capture);
      for (const row of result.rows) trace.push({ step: step++, held: [...held], ...row });
      left -= chunk;
      if (!result.png) continue;
      const png = Buffer.from(result.png.split(',')[1]!, 'base64');
      const { width = 0, height = 0 } = await sharp(png).metadata();
      if (wantHero && result.view) {
        const w = Math.min(boxW, width);
        const h = Math.min(boxH, height);
        const x = Math.round(Math.min(width - w, Math.max(0, result.view.x * width - w / 2)));
        const y = Math.round(Math.min(height - h, Math.max(0, result.view.y * height - h * 0.6)));
        frames.push(
          await sharp(png).extract({ left: x, top: y, width: w, height: h }).png().toBuffer(),
        );
      } else frames.push(png);
    }
  }
  for (const key of held) await page.keyboard.up(key);
  await browser.close();

  if (!frames.length)
    throw new Error('The script is shorter than --every, so no frame was captured');
  rmSync(join(out, 'frames'), { recursive: true, force: true });
  mkdirSync(join(out, 'frames'), { recursive: true });
  frames.forEach((frame, i) =>
    writeFileSync(join(out, 'frames', `${String(i).padStart(3, '0')}.png`), frame),
  );
  const { width: fw = 1, height: fh = 1 } = await sharp(frames[0]!).metadata();
  const gap = 4;
  const rowsCount = Math.ceil(frames.length / cols);
  const tiles: OverlayOptions[] = frames.map((input, i) => ({
    input,
    left: gap + (i % cols) * (fw + gap),
    top: gap + Math.floor(i / cols) * (fh + gap),
  }));
  await sharp({
    create: {
      width: gap + Math.min(cols, frames.length) * (fw + gap),
      height: gap + rowsCount * (fh + gap),
      channels: 3,
      background: '#101418',
    },
  })
    .composite(tiles)
    .png()
    .toFile(join(out, 'filmstrip.png'));
  writeFileSync(
    join(out, 'trace.json'),
    JSON.stringify(
      {
        query: query.toString(),
        do: arg('do') ?? 'none:60',
        every,
        settle,
        fields,
        pageErrors: errors,
        steps: trace,
      },
      null,
      1,
    ),
  );
  console.log(
    `${frames.length} frames over ${trace.length} steps -> ${join(out, 'filmstrip.png')}` +
      (errors.length ? `\n  ! page errors: ${errors.join(' | ')}` : ''),
  );
  if (flag('keep')) {
    console.log(
      `Servers left running: shell http://127.0.0.1:${shellPort}  API http://127.0.0.1:${apiPort}`,
    );
    children.length = 0;
  }
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
} finally {
  stopAll();
  if (ownData && !flag('keep')) rmSync(data, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}
