// Racing creator flow with a failed first Create: the machine must show an
// accessible error, keep the whole draft (photo, typed name/idea, Racing,
// idempotency key), and the retry must travel the real mock pipeline exactly
// once — no double-create — through GAME READY, reload, and library play.
// Only the first Create POST is failed (HTTP 503); everything else is real.
import { expect, test } from '@playwright/test';
import type { GameDetail } from '../../packages/web/src/api';
import { MADE_UP_DEVICES, tap, toGame, toLibrary, toMenu, trackErrors } from './helpers';

test.use({ launchOptions: MADE_UP_DEVICES });

const HERO_NAME = 'Axel Rider';
const CYCLING_BRIEF =
  'High-speed cycling race through neon streets: rival riders, daring overtakes, and a photo finish.';

/** First small multipart field value for `name`, or null when absent. */
function multipartField(body: string, name: string): string | null {
  const match = body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`));
  return match?.[1] ?? null;
}

/** Game id created by this spec file (not a golden): the only id cleanup may delete. */
let ownedGameId: string | null = null;

test.afterEach(async ({ request }) => {
  const id = ownedGameId;
  ownedGameId = null;
  // Owned generated ids look like `g-…`; never touch goldens (`golden-…`).
  if (!id || !id.startsWith('g-')) return;
  const deleted = await request.delete(`/api/games/${id}`);
  expect(deleted.ok()).toBe(true);
});

test('racing creation survives a failed first Create without double-creating', async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const errors = trackErrors(page);

  // Not a cabinet: there is a keyboard, so the words can be typed. The real API
  // underneath is untouched — only the Pi flag is masked for this page.
  await page.route('**/api/system/info', async (route) => {
    const res = await route.fetch();
    const payload = (await res.json()) as Record<string, unknown>;
    await route.fulfill({
      status: res.status(),
      contentType: 'application/json',
      body: JSON.stringify({ ...payload, isPi: false }),
    });
  });

  // Fail ONLY the first Create POST with a controlled 503. The retry (and
  // every other request) falls through to the real mock API and pipeline.
  const postedBodies: string[] = [];
  await page.route('**/api/games', async (route) => {
    const req = route.request();
    if (req.method() !== 'POST') {
      await route.fallback();
      return;
    }
    postedBodies.push(req.postDataBuffer()?.toString('latin1') ?? '');
    if (postedBodies.length === 1) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Mock outage — please retry.' }),
      });
      return;
    }
    await route.fallback();
  });

  await toMenu(page);
  await tap(page, 'KeyX');

  // The idea, typed.
  const step = (name: string) => page.locator(`.menu-words.step-${name}`);
  await expect(step('listen')).toBeAttached();
  await page.getByLabel('Game idea').fill(CYCLING_BRIEF);
  await page.getByLabel('Game idea').press('Enter');

  // The photo, through the kiosk camera using Chromium's fake video device.
  await expect(step('photo')).toBeAttached();
  await tap(page, 'KeyX');
  await expect(step('camera').locator('.menu-prompt')).toBeVisible();
  expect(
    await page.locator('video.menu-eye').evaluate((video: HTMLVideoElement) => video.videoWidth),
  ).toBeGreaterThan(0);
  await tap(page, 'KeyX');
  await expect(step('count')).toBeAttached();
  await expect(step('ready')).toBeAttached();

  // The name, from its row of the ticket.
  const line = (name: string) => page.locator(`.menu-line.${name}`);
  await expect(line('photo')).toContainText("THAT'S YOU");
  await tap(page, 'ArrowUp', 4);
  await expect(line('hero')).toHaveClass(/focused/);
  await tap(page, 'KeyX');
  await page.getByLabel('Hero name').fill(HERO_NAME);
  await page.getByLabel('Hero name').press('Enter');
  await expect(line('hero')).toContainText(HERO_NAME);

  // The kind of game, the last one before "surprise me" again.
  await tap(page, 'ArrowUp', 3);
  await expect(line('type')).toHaveClass(/focused/);
  await tap(page, 'ArrowLeft');
  await expect(line('type')).toContainText('RACER');
  await tap(page, 'ArrowDown', 3);

  // First Create fails with the injected 503: a visible, accessible error…
  await tap(page, 'KeyX');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Mock outage');
  expect(postedBodies).toHaveLength(1);

  // …and the draft is unchanged, also after a step back.
  const unchanged = async () => {
    await expect(line('hero')).toContainText(HERO_NAME);
    await expect(line('type')).toContainText('RACER');
    await expect(line('idea')).toContainText('High-speed cycling');
    await expect(line('photo')).toContainText("THAT'S YOU");
  };
  await unchanged();
  await tap(page, 'KeyZ'); // B → back to the photo step
  await expect(step('photo').locator('.menu-prompt')).toContainText('KEEP MY PHOTO');
  await tap(page, 'KeyA');
  await unchanged();

  // Retry against the real server: same draft, same idempotency key, photo kept.
  const [retryResponse] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/api/games') && res.request().method() === 'POST',
    ),
    tap(page, 'KeyX'),
  ]);
  expect(retryResponse.ok()).toBe(true);
  const created = (await retryResponse.json()) as { jobId: string; gameId: string };
  expect(created.gameId).toBeTruthy();
  ownedGameId = created.gameId;
  expect(postedBodies).toHaveLength(2);

  const [firstBody = '', secondBody = ''] = postedBodies;
  const firstKey = multipartField(firstBody, 'idempotencyKey');
  expect(firstKey).toBeTruthy();
  expect(multipartField(secondBody, 'idempotencyKey')).toBe(firstKey);
  expect(multipartField(firstBody, 'requestedArchetype')).toBe('racing');
  expect(multipartField(secondBody, 'requestedArchetype')).toBe('racing');
  expect(multipartField(firstBody, 'heroName')).toBe(HERO_NAME);
  expect(multipartField(secondBody, 'heroName')).toBe(HERO_NAME);
  expect(multipartField(firstBody, 'details')).toBe(CYCLING_BRIEF);
  expect(multipartField(secondBody, 'details')).toBe(CYCLING_BRIEF);
  expect(firstBody).toContain('name="photo"');
  expect(secondBody).toContain('name="photo"');

  // Replaying the same idempotency key against the real API must NOT create
  // a second game (this is what an ambiguous network failure would hit).
  const gamesBefore = (await (await request.get('/api/games')).json()) as { id: string }[];
  const replay = await request.post('/api/games', {
    multipart: {
      promptText: multipartField(secondBody, 'promptText') ?? 'replay',
      sourceKind: 'voice',
      requestedArchetype: 'racing',
      heroName: HERO_NAME,
      details: CYCLING_BRIEF,
      idempotencyKey: firstKey ?? '',
    },
  });
  expect(replay.ok()).toBe(true);
  expect(((await replay.json()) as { gameId: string }).gameId).toBe(created.gameId);
  const gamesAfter = (await (await request.get('/api/games')).json()) as { id: string }[];
  expect(gamesAfter).toHaveLength(gamesBefore.length);

  // Real pipeline to GAME READY.
  await expect(page.locator('.screen-title', { hasText: 'MUSE IS BUILDING' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText('GAME READY!')).toBeVisible({ timeout: 180_000 });

  // Ready-pack provenance: the spec carries this draft's exact guided-creation
  // brief (name, Racing, cycling details) and records the captured photo; the
  // durable job row agrees. Exact pixel geometry is verified by
  // pipeline/renderer unit tests, not here.
  const detail = (await (await request.get(`/api/games/${created.gameId}`)).json()) as GameDetail;
  const expectedBrief = {
    version: 1,
    heroName: HERO_NAME,
    archetype: 'racing',
    details: CYCLING_BRIEF,
  };
  expect(detail.item.status).toBe('ready');
  expect(detail.item.archetype).toBe('racing');
  expect(detail.spec?.archetype).toBe('racing');
  expect(detail.meta?.requestedArchetype).toBe('racing');
  expect(detail.meta?.sourcePrompt).toContain(HERO_NAME);
  expect(detail.meta?.hadPhoto).toBe(true);
  expect(detail.meta?.creationBrief).toEqual(expectedBrief);
  expect(detail.job?.requestedArchetype).toBe('racing');
  expect(detail.job?.hasPhoto).toBe(true);
  expect(detail.job?.creationBrief).toEqual(expectedBrief);

  // Advertised ten-file racing pack, complete: 3 panoramas, 5 craft strips,
  // scenery + material atlases.
  expect(detail.assets['racingArtRequired']).toBe(true);
  const tenPack = [
    'racingPanorama1',
    'racingPanorama2',
    'racingPanorama3',
    'racingCraftPlayer',
    'racingCraftRival1',
    'racingCraftRival2',
    'racingCraftRival3',
    'racingCraftRival4',
    'racingSceneryAtlas',
    'racingMaterialAtlas',
  ] as const;
  expect(tenPack).toHaveLength(10);
  for (const role of tenPack) expect(detail.assets[role], role).toBe(true);

  // Optional per-racer motion outcome: `animated` publishes the approved
  // six-frame atlas, `neutral` the explicit approved rear — with a reason
  // exactly when neutral.
  expect(detail.meta?.racingArt?.mode).toBe('generated');
  for (const racer of detail.meta?.racingArt?.motion ?? []) {
    expect(['animated', 'neutral']).toContain(racer.status);
    if (racer.status === 'neutral') expect(racer.reason, racer.racer).toBeTruthy();
    else expect(racer.reason, racer.racer).toBeUndefined();
  }

  // Play now: the canvas boots and responds to input.
  await tap(page, 'KeyX');
  const canvas = page.locator('.play-screen canvas');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(600);
  const frameA = await canvas.evaluate(
    (c: HTMLCanvasElement) => c.toDataURL().length + c.toDataURL().slice(0, 512),
  );
  await tap(page, 'KeyX'); // dismiss the how-to card if present (input responds)
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(900);
  await page.keyboard.up('ArrowRight');
  const frameB = await canvas.evaluate(
    (c: HTMLCanvasElement) => c.toDataURL().length + c.toDataURL().slice(0, 512),
  );
  expect(frameB).not.toBe(frameA);

  // Load again, then open the generated game from the library and play it.
  await toLibrary(page);
  await toGame(page, detail.item.title);
  await tap(page, 'KeyX');
  const canvasAfterReload = page.locator('.play-screen canvas');
  await expect(canvasAfterReload).toBeVisible();
  // Actual A through the static how-to card first: only the live game behind
  // it animates, so frames must be compared after this press, not before.
  await tap(page, 'KeyX');
  await page.waitForTimeout(600);
  const frameC = await canvasAfterReload.evaluate(
    (c: HTMLCanvasElement) => c.toDataURL().length + c.toDataURL().slice(0, 512),
  );
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(900);
  await page.keyboard.up('ArrowRight');
  await tap(page, 'KeyX'); // advance the story/title card through real A input
  const frameD = await canvasAfterReload.evaluate(
    (c: HTMLCanvasElement) => c.toDataURL().length + c.toDataURL().slice(0, 512),
  );
  expect(frameD).not.toBe(frameC);

  // The injected 503 may surface as a browser resource console error; account
  // for exactly that signature when present without masking anything else.
  const unexpected = errors.filter((entry) =>
    entry !== 'console: Failed to load resource: the server responded with a status of 503 (Service Unavailable)',
  );
  expect(unexpected).toEqual([]);
});
