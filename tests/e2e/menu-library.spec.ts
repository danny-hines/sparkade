// The menu on a cabinet without a microphone or a camera, its library and its
// next player.
import { expect, test } from '@playwright/test';
import { chosenTitle, neverStart, opening, placeInRow, tap, toLibrary, toMenu } from './helpers';

test('without a microphone or a camera a game can still be started', async ({ page }) => {
  const asked = await neverStart(page);
  await toMenu(page);
  await tap(page, 'KeyX');
  await expect(page.getByText("I CAN'T HEAR YOU")).toBeVisible();
  await tap(page, 'KeyX'); // surprise me
  if (await page.locator('.menu-words.step-photo').count()) await tap(page, 'KeyA');
  await expect(page.locator('.menu-words.step-ready')).toBeAttached();
  await tap(page, 'KeyX');
  await expect(page.getByRole('alert')).toHaveText('Not today');
  expect(asked[0]!.requestedArchetype).toBeTruthy();
});

test('shows one kind of game at a time, and what to do when there is none', async ({ page }) => {
  await page.route('**/api/games', async (route) => {
    const response = await route.fetch();
    const games = (await response.json()) as { id: string; archetype: string }[];
    await route.fulfill({
      response,
      json: games.filter((game) => game.id.startsWith('golden-') && game.archetype !== 'fighter'),
    });
  });
  await toLibrary(page);
  await expect(placeInRow(page)).toHaveText('1 OF 5');
  await tap(page, 'ArrowRight', 2);
  await expect(placeInRow(page)).toHaveText('3 OF 5');
  await tap(page, 'ArrowDown');
  await tap(page, 'ArrowRight');
  await expect(placeInRow(page)).toHaveText('1 OF 1');
  await expect(page.locator('.menu-keys em')).toContainText('PLATFORMER');
  await tap(page, 'ArrowRight');
  await expect(chosenTitle(page)).toHaveText('NONE OF THESE YET');
  await expect(page.locator('.menu-idea')).toHaveText('MAKE THE FIRST FIGHTER.');
  await tap(page, 'KeyZ'); // to the row, empty as it is
  await tap(page, 'KeyZ'); // all of them again
  await expect(placeInRow(page)).toHaveText('1 OF 5');
  await tap(page, 'KeyZ');
  await expect(opening(page)).toBeVisible();
});

test('SELECT opens the settings from the opening and the library, and B goes back', async ({
  page,
}) => {
  const settings = page.locator('.settings-tabs');
  await toMenu(page);
  await tap(page, 'ShiftRight');
  await expect(settings).toBeVisible();
  await tap(page, 'KeyZ');
  await expect(opening(page)).toBeVisible();

  // The words for it are there for a finger, too.
  await page.locator('.menu-settings').click();
  await expect(settings).toBeVisible();
  await tap(page, 'KeyZ');
  await expect(opening(page)).toBeVisible();

  await tap(page, 'ArrowDown');
  await tap(page, 'ArrowRight', 2);
  const title = await chosenTitle(page).textContent();
  await expect(page.locator('.menu-settings')).toBeHidden();
  await tap(page, 'ShiftRight');
  await expect(settings).toBeVisible();
  await tap(page, 'KeyZ');
  await expect(chosenTitle(page)).toHaveText(title!);
  await expect(placeInRow(page)).toContainText('3 OF ');
});

test('SELECT does not take the player away from a game being made', async ({ page }) => {
  await toMenu(page);
  await tap(page, 'KeyX');
  await expect(page.locator('.menu.making')).toBeVisible();
  await expect(page.locator('.menu-settings')).toHaveCount(0);
  await tap(page, 'ShiftRight');
  await page.waitForTimeout(300);
  await expect(page.locator('.settings-tabs')).toHaveCount(0);
  await expect(page.locator('.menu.making')).toBeVisible();
});

test('goes back to the start for the next player', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await expect(opening(page)).toBeVisible();
  await expect(page.locator('.menu-down')).toBeVisible();
  const press = async (key: string) => {
    await page.keyboard.down(key);
    await page.waitForTimeout(60);
    await page.keyboard.up(key);
    await page.waitForTimeout(60);
  };
  await press('ArrowDown');
  await press('ArrowRight');
  await expect(placeInRow(page)).toContainText('2 OF ');
  await page.clock.fastForward(5 * 60_000 + 10_100);
  await expect(opening(page)).toBeVisible();
  await press('ArrowDown');
  await expect(placeInRow(page)).toContainText('1 OF ');
});
