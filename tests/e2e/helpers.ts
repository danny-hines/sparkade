import { expect, type Page } from '@playwright/test';

/** The dev shell that serves the DEV-only lab pages (see playwright.config.ts). */
export const DEV_SHELL = `http://127.0.0.1:${process.env.SPARKADE_E2E_SHELL_PORT ?? '5198'}`;

/**
 * Tap a key long enough to span at least one 60 Hz input poll.
 * Default keyboard map: arrows = d-pad, X=A, Z=B, Enter=START, RShift=SELECT.
 */
export async function tap(page: Page, code: string, times = 1): Promise<void> {
  for (let i = 0; i < times; i++) {
    await page.keyboard.down(code);
    await page.waitForTimeout(70);
    await page.keyboard.up(code);
    await page.waitForTimeout(90);
  }
}

export async function hold(page: Page, code: string, ms: number): Promise<void> {
  await page.keyboard.down(code);
  await page.waitForTimeout(ms);
  await page.keyboard.up(code);
  await page.waitForTimeout(100);
}

/** What the machine asks while nobody is making anything. */
export const opening = (page: Page) =>
  page.locator('.menu.machine .menu-words.opening h1', { hasText: 'WHAT SHOULD WE MAKE?' });
/** The chosen game of the library, when the buttons go to the row. */
export const chosenTile = (page: Page) => page.locator('.menu.library .menu-tile.focused');
export const chosenTitle = (page: Page) => page.locator('.menu-about h1');
/** "3 OF 7" */
export const placeInRow = (page: Page) => page.locator('.menu-keys > span:last-child');

/** The opening screen, with its games loaded. */
export async function toMenu(page: Page): Promise<void> {
  await page.goto('/');
  await expect(opening(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.menu-down')).toBeVisible();
}

/** The library, at the newest game. */
export async function toLibrary(page: Page): Promise<void> {
  await toMenu(page);
  await tap(page, 'ArrowDown');
  await expect(chosenTile(page)).toBeVisible();
}

/** Along the row to a game. */
export async function toGame(page: Page, title: string): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if ((await chosenTitle(page).textContent()) === title) return;
    await tap(page, 'ArrowRight');
  }
  await expect(chosenTitle(page)).toHaveText(title);
}

/** The settings are at the end of the kinds of game, under the row. */
export async function toSettings(page: Page): Promise<void> {
  await toLibrary(page);
  await tap(page, 'ArrowDown');
  await tap(page, 'ArrowLeft');
  await expect(page.locator('.menu-filters .focused')).toHaveText('SETTINGS');
  await tap(page, 'KeyX');
  await expect(page.locator('.settings-tabs')).toBeVisible();
}

/** Lets a page have a microphone and a camera, both made up by the browser. */
export const MADE_UP_DEVICES = {
  args: ['--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
};

/** Without an idea or a photo to the ticket, and there to a kind of game this
 * many steps to the right. Needs MADE_UP_DEVICES. */
export async function toTicket(page: Page, right = 0): Promise<void> {
  await toMenu(page);
  await tap(page, 'KeyX');
  await expect(page.locator('.menu-words.step-listen .menu-prompt')).toContainText('SURPRISE ME');
  await tap(page, 'KeyA');
  await expect(page.locator('.menu-words.step-photo')).toBeAttached();
  await tap(page, 'KeyA');
  await expect(page.locator('.menu-words.step-ready')).toBeAttached();
  if (!right) return;
  await tap(page, 'ArrowUp', 3); // photo, idea, type
  await expect(page.locator('.menu-line.type')).toHaveClass(/focused/);
  await tap(page, 'ArrowRight', right);
  await tap(page, 'ArrowDown', 3);
}

/** For what is not about making the game itself: the server says no. What it
 * was asked for, each time. */
export async function neverStart(page: Page): Promise<Record<string, string>[]> {
  const asked: Record<string, string>[] = [];
  await page.route('**/api/games', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataBuffer()?.toString('latin1') ?? '';
    const parts = body.matchAll(/name="(\w+)"\r\n\r\n([^\r]*)/g);
    asked.push(Object.fromEntries([...parts].map(([, name, value]) => [name!, value!])));
    return route.fulfill({ status: 503, json: { error: 'Not today' } });
  });
  return asked;
}

/** Collect uncaught console errors / page errors for a page. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (text.includes('favicon')) return; // benign missing icon
      errors.push(`console: ${text}`);
    }
  });
  return errors;
}
