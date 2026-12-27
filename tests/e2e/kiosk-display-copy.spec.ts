import { expect, test, type Page } from '@playwright/test';
import { opening } from './helpers';

// The shell samples keys once per frame. After a clock jump, a quick tap can land
// between frames, so hold each state until the broker has seen it.
async function press(page: Page, key: string): Promise<void> {
  const frames = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  await frames();
  await page.keyboard.down(key);
  await frames();
  await page.keyboard.up(key);
  await frames();
}

test('loads saved kiosk copy, refreshes after idle and in Settings, retains it offline and restores defaults', async ({
  page,
}) => {
  await page.clock.install();
  let copy: unknown = { title: 'Launch Party', tagline: 'Dream up your next game' };
  let offline = false;
  let refreshed = 0;
  await page.route('**/api/cloud/registration*', async (route) => {
    if (!route.request().url().includes('cached=1')) refreshed++;
    if (offline) return route.fulfill({ status: 503, json: { error: 'offline' } });
    await route.fulfill({
      json: { state: 'registered', origin: 'https://sparkade.dev', displayCopy: copy },
    });
  });
  // Menus return to attract after five idle minutes; the shell checks every 10 s.
  const idleToAttract = async () => {
    await page.clock.fastForward(5 * 60_000 + 10_100);
    await expect(opening(page)).toBeVisible();
  };
  await page.goto('/');
  await expect(page.locator('.menu-title')).toHaveText('Launch Party');
  await expect(page.locator('.menu-tagline')).toHaveText('Dream up your next game');
  await expect.poll(() => refreshed).toBe(1);

  await press(page, 'ArrowDown');
  await expect(page.locator('.menu.library .menu-title')).toHaveText('Launch Party');
  copy = { title: 'Event Day Two', tagline: 'Another day of games' };
  // Registration is never polled: each check wakes the cloud database.
  await page.clock.fastForward(60_100);
  await expect(page.locator('.menu-title')).toHaveText('Launch Party');
  expect(refreshed).toBe(1);

  // A visitor starting after the idle timeout triggers the next check.
  await idleToAttract();
  await press(page, 'ArrowDown');
  await expect.poll(() => refreshed).toBe(2);
  await expect(page.locator('.menu-title')).toHaveText('Event Day Two');

  offline = true;
  await idleToAttract();
  await expect(page.locator('.menu-title')).toHaveText('Event Day Two');
  await press(page, 'ArrowDown');
  await expect.poll(() => refreshed).toBe(3);
  await expect(page.locator('.menu-title')).toHaveText('Event Day Two');

  // Opening Settings checks immediately.
  offline = false;
  copy = { title: '', tagline: '' };
  await press(page, 'ArrowDown');
  await press(page, 'ArrowLeft');
  await press(page, 'KeyX');
  await expect(page.locator('.settings-tabs')).toBeVisible();
  await expect.poll(() => refreshed).toBe(4);
  await press(page, 'KeyZ');
  await expect(page.locator('.menu-title')).toHaveText('SPARKADE');
});

test('saved copy is visible before a cloud request completes and long event copy fits', async ({
  page,
}) => {
  const copy = { title: 'W'.repeat(40), tagline: 'Event adventures await! '.repeat(5).trim() };
  let release!: () => void;
  const cloudGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/cloud/registration*', async (route) => {
    if (!route.request().url().includes('cached=1')) await cloudGate;
    await route.fulfill({ json: { state: 'registered', displayCopy: copy } });
  });
  try {
    await page.goto('/');
    await expect(page.locator('.menu-title')).toHaveText(copy.title);
    await page.evaluate(() => document.fonts.ready);
    const title = (await page.locator('.menu-title').boundingBox())!;
    const tagline = (await page.locator('.menu-tagline').boundingBox())!;
    const question = (await opening(page).boundingBox())!;
    expect(title.x).toBeGreaterThanOrEqual(0);
    expect(title.x + title.width).toBeLessThanOrEqual(tagline.x);
    expect(tagline.y).toBeGreaterThanOrEqual(0);
    expect(tagline.x + tagline.width).toBeLessThanOrEqual(1024);
    expect(Math.max(title.y + title.height, tagline.y + tagline.height)).toBeLessThanOrEqual(
      question.y + question.height,
    );
    await page.screenshot({ path: test.info().outputPath('event-attract.png') });
    await press(page, 'ArrowDown');
    await expect(page.locator('.menu.library .menu-title')).toHaveText(copy.title);
    const header = (await page.locator('.menu-title').boundingBox())!;
    const make = (await page.locator('.menu-make-tag').boundingBox())!;
    expect(header.x + header.width).toBeLessThanOrEqual(make.x);
    await page.screenshot({ path: test.info().outputPath('event-library.png') });
  } finally {
    release();
  }
});

test('uses built-in copy when no saved settings exist and the cloud is unavailable', async ({
  page,
}) => {
  await page.route('**/api/cloud/registration*', (route) =>
    route.fulfill({ status: 503, json: { error: 'offline' } }),
  );
  await page.goto('/');
  await expect(page.locator('.menu-title')).toHaveText('SPARKADE');
  await expect(page.locator('.menu-tagline')).toHaveText('The arcade that dreams up its own games');
});
