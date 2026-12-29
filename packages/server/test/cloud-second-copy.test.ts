// A cloud painting that is late is ordered once more beside itself
// (`executeProviderTask`): which orders are sent, when, and what is paid for.
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { executeProviderTask, providerUsageEvent } from '../src/pipeline/durable-provider';
import type { ProviderTask } from '../src/pipeline/durable-pass';
import type { PipelineState } from '../src/pipeline/job-state';
import { withMetaApiKey } from '../src/providers/base';
import { withProviderRequestPolicy } from '../src/providers/request-policy';
import { defaultConfig } from '../src/storage/config';

const config = defaultConfig();
let red = '';
let blue = '';
/** Every order sent: when (s), with which key, and whether it was cancelled. */
let orders: { at: number; key: string | null; cancelled: boolean }[] = [];
let started = 0;

/** Answers the nth order after `seconds[n]`, or never. */
function painter(seconds: (number | null)[], pictures: string[] = []) {
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init: RequestInit) => {
      const n = orders.length;
      const order = {
        at: (Date.now() - started) / 1000,
        key: new Headers(init.headers).get('authorization'),
        cancelled: false,
      };
      orders.push(order);
      return new Promise<Response>((resolve, reject) => {
        init.signal!.addEventListener('abort', () => {
          order.cancelled = true;
          reject(new DOMException('aborted', 'AbortError'));
        });
        const wait = seconds[n];
        if (wait != null)
          setTimeout(
            () => resolve(Response.json({ data: [{ b64_json: pictures[n] ?? red }] })),
            wait * 1000,
          );
      });
    }),
  );
}
const edit = (model = 'meta:muse-image-2.0'): ProviderTask => ({
  id: 'leap',
  kind: 'image-edit',
  request: { role: 'hero-leap', prompt: 'A leap', model, width: 8, height: 8, image: red },
});
const colour = async (picture: string) => {
  const { data } = await sharp(Buffer.from(picture, 'base64'))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data[0]! > data[2]! ? 'red' : 'blue';
};

beforeEach(async () => {
  const square = (background: string) =>
    sharp({ create: { width: 8, height: 8, channels: 3, background } })
      .png()
      .toBuffer()
      .then((png) => png.toString('base64'));
  red = await square('#ff0000');
  blue = await square('#0000ff');
  orders = [];
  vi.stubEnv('SPARKADE_PROVIDER', undefined);
  vi.stubEnv('SPARKADE_IMAGE_SECOND_REQUEST_MS', undefined);
  vi.stubEnv('META_API_KEY', 'server-key');
  vi.stubEnv('GEMINI_API_KEY', 'google-key');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  started = Date.now();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a cloud painting that is late', () => {
  it('comes from a second copy of the order, and both are counted as paid', async () => {
    painter([null, 11], [red, blue]);
    const secondCopy = vi.fn(async () => true);
    const task = edit();
    // The kiosk's own key, which is only known inside its request.
    const answer = withMetaApiKey('kiosk-key', () =>
      executeProviderTask(task, config, 'game', { secondCopy }),
    );
    await vi.advanceTimersByTimeAsync(34_900);
    expect(orders).toHaveLength(1);
    expect(secondCopy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(11_200);
    const result = await answer;
    expect(result).toMatchObject({ kind: 'image-edit', costUsd: 0.02 });
    expect(await colour((result as { image: string }).image)).toBe('blue');
    expect(orders).toEqual([
      { at: 0, key: 'Bearer kiosk-key', cancelled: true },
      { at: 35, key: 'Bearer kiosk-key', cancelled: false },
    ]);
    expect(secondCopy).toHaveBeenCalledOnce();
    const state = { config, job: { id: 'job', gameId: 'game' } } as unknown as PipelineState;
    expect(providerUsageEvent(task, result, state, 1)).toMatchObject({ costUsd: 0.02 });
  });

  it('is left alone when it comes in time', async () => {
    painter([30]);
    const secondCopy = vi.fn(() => true);
    const answer = executeProviderTask(edit(), config, 'game', { secondCopy });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await answer).toMatchObject({ costUsd: 0.01 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(orders).toHaveLength(1);
    expect(secondCopy).not.toHaveBeenCalled();
  });

  it('uses the first order when that comes first after all, and cancels the copy', async () => {
    painter([40, 20], [red, blue]);
    const answer = executeProviderTask(edit(), config, 'game', { secondCopy: () => true });
    await vi.advanceTimersByTimeAsync(40_000);
    const result = (await answer) as { image: string; costUsd: number };
    expect(await colour(result.image)).toBe('red');
    expect(result.costUsd).toBe(0.02);
    expect(orders.map((order) => order.cancelled)).toEqual([false, true]);
  });

  it.each([
    ['the host has none left', { secondCopy: async () => false }],
    [
      'the host cannot be asked',
      {
        secondCopy: async () => {
          throw new Error('database');
        },
      },
    ],
    ['the host offers none', {}],
  ])('is waited for when %s', async (_why, host) => {
    painter([70]);
    const answer = executeProviderTask(edit(), config, 'game', host);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(await answer).toMatchObject({ costUsd: 0.01 });
    expect(orders).toHaveLength(1);
  });

  it('is waited for when the spending limits refuse the copy', async () => {
    painter([70]);
    let asked = 0;
    const answer = withProviderRequestPolicy(
      async () => {
        if (++asked === 2) throw new Error('budget reached');
        return async () => {};
      },
      () => executeProviderTask(edit(), config, 'game', { secondCopy: () => true }),
    );
    await vi.advanceTimersByTimeAsync(70_000);
    expect(await answer).toMatchObject({ kind: 'image-edit' });
    expect(asked).toBe(2);
    expect(orders).toHaveLength(1);
  });

  it('is given up after two minutes, both copies together, for the host to order again', async () => {
    painter([null, null]);
    const answer = executeProviderTask(edit(), config, 'game', { secondCopy: () => true });
    const failed = expect(answer).rejects.toMatchObject({ status: 408, transient: true });
    await vi.advanceTimersByTimeAsync(119_900);
    expect(orders.map((order) => order.cancelled)).toEqual([false, false]);
    await vi.advanceTimersByTimeAsync(200);
    await failed;
    expect(orders.map((order) => order.cancelled)).toEqual([true, true]);
  });

  it('a refused order is not sent again: that is the host’s to decide', async () => {
    const fetch = vi.fn(async () => new Response('not allowed', { status: 400 }));
    vi.stubGlobal('fetch', fetch);
    await expect(
      executeProviderTask(edit(), config, 'game', { secondCopy: () => true }),
    ).rejects.toMatchObject({ status: 400 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('waits longer for the slower painter of the covers and cards', async () => {
    painter([null, 14], [red, blue]);
    const task: ProviderTask = {
      id: 'cover',
      kind: 'image',
      request: { role: 'keyArt', label: 'Cover', prompt: 'A cover' },
    };
    const answer = executeProviderTask(task, config, 'game', { secondCopy: () => true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await answer).toEqual({ kind: 'image', image: blue, imageCount: 2 });
    expect(orders.map((order) => order.at)).toEqual([0, 45]);
  });

  it('is waited for from a painter with a higher price', async () => {
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) =>
          setTimeout(
            () =>
              resolve(
                Response.json({
                  steps: [{ type: 'model_output', content: [{ type: 'image', data: red }] }],
                }),
              ),
            70_000,
          ),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const answer = executeProviderTask(edit('google:gemini-nano-banana-3'), config, 'game', {
      secondCopy: () => true,
    });
    await vi.advanceTimersByTimeAsync(70_000);
    expect(await answer).toMatchObject({ kind: 'image-edit' });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('can be turned off, or given another wait', async () => {
    vi.stubEnv('SPARKADE_IMAGE_SECOND_REQUEST_MS', '0');
    painter([70]);
    const off = executeProviderTask(edit(), config, 'game', { secondCopy: () => true });
    await vi.advanceTimersByTimeAsync(70_000);
    await off;
    expect(orders).toHaveLength(1);

    vi.stubEnv('SPARKADE_IMAGE_SECOND_REQUEST_MS', '20000');
    orders = [];
    started = Date.now();
    painter([null, 5]);
    const sooner = executeProviderTask(edit(), config, 'game', { secondCopy: () => true });
    await vi.advanceTimersByTimeAsync(25_000);
    await sooner;
    expect(orders.map((order) => order.at)).toEqual([0, 20]);
  });
});
