// Making a game at the machine, on a cabinet's buttons. The words, the prices
// and the refusals are the mock provider's.
import { expect, test, type Page } from '@playwright/test';
import {
  MADE_UP_DEVICES,
  chosenTile,
  neverStart,
  placeInRow,
  tap,
  toLibrary,
  toMenu,
  toTicket,
  trackErrors,
} from './helpers';

test.use({ launchOptions: MADE_UP_DEVICES });

const step = (page: Page, name: string) => page.locator(`.menu-words.step-${name}`);
const line = (page: Page, name: string) => page.locator(`.menu-line.${name}`);

test('five presses take a spoken idea and a photo to a start', async ({ page }) => {
  const asked = await neverStart(page);
  await toMenu(page);
  await tap(page, 'KeyX'); // make one
  await expect(step(page, 'listen').locator('.menu-prompt')).toBeVisible();
  await page.waitForTimeout(900);
  await tap(page, 'KeyX'); // that was it
  await expect(page.getByText("HERE'S WHAT I HEARD")).toBeVisible();
  const heard = await page.locator('.menu-words [role="status"]').textContent();
  expect(heard).toBeTruthy();
  await expect(step(page, 'photo')).toBeAttached(); // by itself, once it can be read
  await tap(page, 'KeyX'); // the camera
  await expect(step(page, 'camera').locator('.menu-prompt')).toBeVisible();
  await tap(page, 'KeyX'); // 3, 2, 1
  await expect(step(page, 'ready')).toBeAttached();
  await expect(line(page, 'photo')).toContainText("THAT'S YOU");
  await tap(page, 'KeyX'); // start
  await expect(page.getByRole('alert')).toHaveText('Not today');
  expect(asked).toHaveLength(1);
  expect(asked[0]!.details).toBe(heard);
  expect(asked[0]!.sourceKind).toBe('voice');
});

test('a finger can press what the buttons press', async ({ page }) => {
  await neverStart(page);
  await toMenu(page);
  await page.locator('.menu-down').click();
  await expect(chosenTile(page)).toBeVisible();
  await page.locator('.menu-tile').nth(2).click();
  await expect(placeInRow(page)).toContainText('3 OF ');
  await page.locator('.menu-make-tag').click();
  await expect(step(page, 'listen')).toBeAttached();
});

test('without the internet the idea waits, also through the WiFi settings', async ({ page }) => {
  const errors = trackErrors(page);
  const asked = await neverStart(page);
  await toTicket(page, 2);
  const online = (is: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(navigator, 'onLine', { value, configurable: true });
      window.dispatchEvent(new Event(value ? 'online' : 'offline'));
    }, is);
  await online(false);
  await expect(step(page, 'ready').locator('.menu-prompt')).toContainText('TO SET UP WIFI');
  await tap(page, 'KeyX'); // nothing starts
  expect(asked).toHaveLength(0);
  await tap(page, 'KeyA');
  await expect(page.locator('.settings-tab.focused')).toHaveText('WiFi');
  await online(true);
  await tap(page, 'KeyZ');
  await expect(step(page, 'ready')).toBeAttached();
  await expect(line(page, 'type')).toContainText('FIGHTER');
  expect(errors).toEqual([]);
});

test('makes one like a game of the library', async ({ page }) => {
  await page.route('**/api/games', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const games = (await response.json()) as { idea?: string; archetype: string }[];
    await route.fulfill({
      response,
      json: games
        .filter((game) => game.archetype === 'fighter')
        .map((game) => ({ ...game, idea: 'Two librarians settle a late fee' })),
    });
  });
  await toLibrary(page);
  await expect(page.locator('.menu-idea')).toContainText('Two librarians settle a late fee');
  await tap(page, 'KeyS');
  await expect(step(page, 'photo')).toBeAttached();
  await tap(page, 'KeyA');
  await expect(line(page, 'idea')).toContainText('Two librarians settle a');
  await expect(line(page, 'type')).toContainText('FIGHTER');
});

test.describe('on a Portal', () => {
  // Its shell hands the USB controller's reports to the page.
  test.use({ userAgent: 'SparkadePortal/0.1' });

  test('with a keyboard the words can be typed, and finished on the stick', async ({ page }) => {
    await page.route('**/api/system/info', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), isPi: false } });
    });
    await page.route('**/api/settings', async (route) => {
      const response = await route.fetch();
      const settings = await response.json();
      settings.input.gamepad = { b0: 'A' };
      await route.fulfill({ response, json: settings });
    });
    await toMenu(page);
    await tap(page, 'KeyX');
    const field = page.getByLabel('Game idea');
    await field.focus();
    await expect(page.locator('.menu-prompt')).toContainText("WHEN YOU'RE DONE");
    await field.press('Escape'); // nothing typed: it listens again
    await expect(page.locator('.menu-prompt')).toContainText('SURPRISE ME');
    await field.fill('A lighthouse keeper who fights fog');
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('sparkade:usb-gamepad', {
          detail: { buttons: Array.from({ length: 10 }, (_, i) => i === 0), axes: [0, 0] },
        }),
      ),
    );
    await expect(step(page, 'photo')).toBeAttached();
  });
});
