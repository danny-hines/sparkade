// The attract mode: with nobody there, the menu's machine makes one game after
// another and bots play them, until any input. The page's own time is moved on,
// so that nobody has to wait for it here.
import { expect, test, type Page } from '@playwright/test';
import { chosenTile, opening, tap, toLibrary, toMenu, trackErrors } from './helpers';

declare global {
  interface Window {
    pass(ms: number): void;
  }
}

const IDLE_MS = 31_000;
const PLAY_MS = 30_000;

const reel = (page: Page) => page.locator('.menu-reel');
const playing = (page: Page) => page.locator('.menu-reel.at-play');
const title = (page: Page) => page.locator('.menu-reel-line span');
const pass = (page: Page, ms: number) => page.evaluate((by) => window.pass(by), ms);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let off = 0;
    const now = Date.now.bind(Date);
    const at = performance.now.bind(performance);
    const frame = window.requestAnimationFrame.bind(window);
    Date.now = () => now() + off;
    performance.now = () => at() + off;
    window.requestAnimationFrame = (draw) => frame((t) => draw(t + off));
    window.pass = (ms) => (off += ms);
  });
});

async function toReel(page: Page): Promise<void> {
  await pass(page, IDLE_MS);
  await expect(playing(page)).toBeVisible({ timeout: 40_000 });
}
/** How much of the game's picture is not the same half a second later. */
async function moves(page: Page): Promise<boolean> {
  const picture = () =>
    page.evaluate(() => {
      const from = document.querySelector<HTMLCanvasElement>('.menu-reel canvas')!;
      const small = document.createElement('canvas');
      small.width = 64;
      small.height = 38;
      const ctx = small.getContext('2d')!;
      ctx.drawImage(from, 0, 0, 64, 38);
      return [...ctx.getImageData(0, 0, 64, 38).data];
    });
  const one = await picture();
  await page.waitForTimeout(500);
  const two = await picture();
  return one.filter((value, n) => Math.abs(value - two[n]!) > 12).length > 40;
}

test('games play themselves, one after another, until somebody is there', async ({ page }) => {
  const errors = trackErrors(page);
  await toMenu(page);
  await toReel(page);
  const first = await title(page).textContent();
  await expect(page.getByText('PRESS ANY BUTTON')).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await moves(page)).toBe(true);

  await pass(page, PLAY_MS);
  // The machine again, with another idea; and that is played as well.
  await expect(title(page)).not.toHaveText(first!, { timeout: 40_000 });
  await expect(playing(page)).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('.menu-reel canvas')).toHaveCount(1);

  // The button that ends it does nothing else, however long it is held.
  await page.keyboard.down('ArrowDown');
  await expect(reel(page)).not.toHaveClass(/at-/);
  await page.waitForTimeout(900);
  await expect(opening(page)).toBeVisible();
  await expect(page.locator('.menu-reel canvas')).toHaveCount(0);
  await page.keyboard.up('ArrowDown');
  await page.waitForTimeout(100);
  await tap(page, 'ArrowDown');
  await expect(chosenTile(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a button that means nothing ends it too', async ({ page }) => {
  await toMenu(page);
  await toReel(page);
  await tap(page, 'KeyP');
  await expect(reel(page)).not.toHaveClass(/at-/);
  await expect(opening(page)).toBeVisible();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });
  test('a finger ends it, and does not press what is under it', async ({ page }) => {
    await toMenu(page);
    await toReel(page);
    await page.touchscreen.tap(120, 390); // the machine's red button
    await expect(reel(page)).not.toHaveClass(/at-/);
    await page.waitForTimeout(300);
    await expect(opening(page)).toBeVisible();
  });
});

test('the menu stays the player’s while somebody is at it', async ({ page }) => {
  await toLibrary(page);
  await pass(page, IDLE_MS);
  await page.waitForTimeout(1500);
  await expect(chosenTile(page)).toBeVisible(); // the library has longer
  await tap(page, 'ArrowUp');
  await expect(opening(page)).toBeVisible();
  await pass(page, IDLE_MS - 11_000);
  await page.waitForTimeout(1500);
  await expect(reel(page)).not.toHaveClass(/at-/);
});

test('not for someone who asked for little motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toMenu(page);
  await pass(page, IDLE_MS);
  await page.waitForTimeout(12_000);
  await expect(reel(page)).not.toHaveClass(/at-/);
  await expect(opening(page)).toBeVisible();
});
