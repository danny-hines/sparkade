// The kiosk estimate route: a Platformer estimate is priced as a platformer2
// game only for a kiosk that names platformer2 while the kiosk switch is on.
// Every other request, and every older kiosk, gets the answer it got before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { signGenerationToken } from '@sparkade/generation/service-auth';
import {
  generationEstimate,
  platformer2GenerationEstimate,
} from '@sparkade/server/pipeline/generation-estimate';
import { defaultConfig } from '@sparkade/server/storage/config';

vi.mock('../lib/generation/store', () => ({ getJob: vi.fn() }));
vi.mock('../lib/generation/storage', () => ({ readPrivate: vi.fn() }));
vi.mock('workflow/api', () => ({ start: vi.fn() }));
vi.mock('../workflows/generate-game', () => ({ generateGameWorkflow: vi.fn() }));

import { GET } from '../app/api/generation/v1/[...path]/route';

const secret = 'test-preview-generation-secret-at-least-32';
const token = signGenerationToken(
  {
    owner: 'kiosk:estimate-test',
    kioskId: 'estimate-test',
    name: 'Estimate test kiosk',
    defaultFeedVisibility: 'unlisted' as const,
  },
  'generation',
  secret,
);
const estimate = async (query: string) => {
  const response = await GET(
    new NextRequest(`https://sparkade.dev/api/generation/v1/estimate?${query}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
    { params: Promise.resolve({ path: ['estimate'] }) },
  );
  expect(response.status).toBe(200);
  return response.json();
};
const plain = (photo: boolean, archetype: 'platformer' | 'shooter') =>
  JSON.parse(JSON.stringify(generationEstimate(defaultConfig(), photo, archetype, false)));
const NEW_KIOSK = 'platformer,shooter,hshooter,fighter,adventure,racing,platformer2';

beforeEach(() => {
  vi.stubEnv('SPARKADE_GENERATION_BACKEND', 'vercel');
  vi.stubEnv('SPARKADE_GENERATION_SECRET', secret);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the kiosk estimate route', () => {
  it('prices a Platformer as before while the kiosk switch is off, whatever the kiosk names', async () => {
    expect(await estimate('archetype=platformer&photo=1')).toEqual(plain(true, 'platformer'));
    expect(await estimate(`archetype=platformer&photo=1&playable=${NEW_KIOSK}`)).toEqual(
      plain(true, 'platformer'),
    );
  });

  it('prices a Platformer as platformer2 only for a kiosk that names it, with the switch on', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
    vi.stubEnv('SPARKADE_PLATFORMER2_KIOSKS', '1');
    const platformer2 = JSON.parse(
      JSON.stringify(platformer2GenerationEstimate(defaultConfig(), true, false)),
    );
    expect(platformer2).not.toEqual(plain(true, 'platformer'));
    expect(await estimate(`archetype=platformer&photo=1&playable=${NEW_KIOSK}`)).toEqual(
      platformer2,
    );
    // As a kiosk's own server sends it, with the commas escaped.
    expect(
      await estimate(`archetype=platformer&photo=1&playable=${encodeURIComponent(NEW_KIOSK)}`),
    ).toEqual(platformer2);
    // An older kiosk (no list), a list without platformer2, a malformed list.
    for (const query of ['', '&playable=platformer,shooter', '&playable=platformer2,,x'])
      expect(await estimate(`archetype=platformer&photo=1${query}`), query).toEqual(
        plain(true, 'platformer'),
      );
    // Every other game type is untouched.
    expect(await estimate(`archetype=shooter&playable=${NEW_KIOSK}`)).toEqual(
      plain(false, 'shooter'),
    );
  });
});
