// A stored platformer2 game (made by scripts/platformer2-handmade-game.mts, no
// model calls) shows in the kiosk library as a Platformer and boots on the real
// play screen, its hero loaded from the game's own assets, with no page errors.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { hold, tap, toMenu, trackErrors } from './helpers';

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

test('a stored platformer2 game boots on the real play screen', async ({ page }) => {
  test.setTimeout(180_000);
  // The API serves .e2e-data (playwright.config.ts); the script also writes the
  // game's database row, so the running server lists it straight away.
  const gameId = execFileSync(
    'npx',
    ['tsx', 'scripts/platformer2-handmade-game.mts', '--data', join(root, '.e2e-data')],
    { cwd: root, encoding: 'utf8' },
  )
    .trim()
    .split('\n')
    .at(-1)!;
  expect(gameId).toMatch(/^g-[0-9a-f]{10}$/);

  const errors = trackErrors(page);
  const heroRequests: string[] = [];
  page.on('response', (response) => {
    if (response.url().includes(`/api/games/${gameId}/assets/platformer2-hero`))
      heroRequests.push(`${response.status()} ${response.url().split('/').at(-1)}`);
  });
  await toMenu(page);

  // Select the game in the library by its title.
  const focused = page.locator('.home-item.game.focused');
  for (let i = 0; i < 40; i++) {
    await tap(page, 'ArrowDown');
    if (((await focused.textContent().catch(() => '')) ?? '').includes('Mannequin Trial')) break;
  }
  await expect(focused).toContainText('Mannequin Trial');
  await expect(focused.locator('.badge.type')).toHaveText('Platformer');
  await tap(page, 'KeyX'); // into the detail panel
  await tap(page, 'KeyX'); // Play (the first action)

  const canvas = page.locator('.play-screen canvas');
  await expect(canvas).toBeVisible();
  await expect
    .poll(() => heroRequests)
    .toEqual(
      expect.arrayContaining(['200 platformer2-hero.json', '200 platformer2-hero-sheet-1x.png']),
    );
  await page.waitForTimeout(600);
  const before = await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  // How-to and story cards (A also jumps once play starts, which is harmless).
  for (let i = 0; i < 8; i++) {
    await tap(page, 'KeyX');
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(1500); // land
  await hold(page, 'ArrowRight', 500);
  const after = await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  expect(after).not.toBe(before);

  const proof = process.env.SPARKADE_P2_PROOF_DIR;
  if (proof) {
    mkdirSync(proof, { recursive: true });
    await page.screenshot({ path: join(proof, 'play-screen.png') });
  }
  expect(errors).toEqual([]);

  // Back to the library, as from any game.
  await hold(page, 'Enter', 2400);
  await expect(page.locator('.home-list')).toBeVisible({ timeout: 10_000 });
});
