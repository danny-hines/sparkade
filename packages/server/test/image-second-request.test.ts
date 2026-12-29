import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { hedged } from '../src/providers/hedge';
import { MetaImageAdapter } from '../src/providers/meta-image';
import { GenerationRunner, IMAGE_SECOND_REQUEST_AFTER_MS } from '../src/pipeline/runner';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A request that answers `value` after `ms`, or fails, and notes its cancelling. */
function request<T>(ms: number, value: T | Error, log: string[], name: string) {
  return (signal: AbortSignal) =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => (value instanceof Error ? reject(value) : resolve(value)), ms);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        log.push(`${name} cancelled`);
        reject(new Error('aborted'));
      });
    });
}

describe('a second copy of a late request', () => {
  it('is not sent when the request answers in time', async () => {
    const sent: string[] = [];
    const answer = await hedged(
      (signal, which) => {
        sent.push(which);
        return request(10, 'one', sent, which)(signal);
      },
      { afterMs: 60 },
    );
    await sleep(80);
    expect(answer).toBe('one');
    expect(sent).toEqual(['first']);
  });

  it('answers for a request that hangs, and the hung request is cancelled', async () => {
    const log: string[] = [];
    let seconds = 0;
    const started = Date.now();
    const answer = await hedged(
      (signal, which) =>
        which === 'first'
          ? request(10_000, 'never', log, 'first')(signal)
          : request(15, 'second', log, 'second')(signal),
      { afterMs: 30, onSecond: () => seconds++ },
    );
    expect(answer).toBe('second');
    expect(seconds).toBe(1);
    expect(log).toEqual(['first cancelled']);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('uses the first request when it answers before its copy, and cancels the copy', async () => {
    const log: string[] = [];
    const answer = await hedged(
      (signal, which) =>
        which === 'first'
          ? request(60, 'first', log, 'first')(signal)
          : request(10_000, 'never', log, 'second')(signal),
      { afterMs: 20 },
    );
    expect(answer).toBe('first');
    expect(log).toEqual(['second cancelled']);
  });

  it('a request that fails outright is not sent again: that is the caller’s retry', async () => {
    const sent: string[] = [];
    await expect(
      hedged(
        (signal, which) => {
          sent.push(which);
          return request<string>(5, new Error('HTTP 500'), sent, which)(signal);
        },
        { afterMs: 30 },
      ),
    ).rejects.toThrow('HTTP 500');
    await sleep(50);
    expect(sent).toEqual(['first']);
  });

  it('waits for the copy when the first request fails after it was sent', async () => {
    const answer = await hedged(
      (signal, which) =>
        which === 'first'
          ? request<string>(40, new Error('request timed out'), [], 'first')(signal)
          : request(40, 'second', [], 'second')(signal),
      { afterMs: 15 },
    );
    expect(answer).toBe('second');
  });

  it('reports the first request’s error when both fail', async () => {
    await expect(
      hedged(
        (signal, which) =>
          which === 'first'
            ? request<string>(50, new Error('first failed'), [], 'first')(signal)
            : request<string>(5, new Error('second failed'), [], 'second')(signal),
        { afterMs: 15 },
      ),
    ).rejects.toThrow('first failed');
  });

  it('is not sent when not allowed, or when turned off', async () => {
    const sent: string[] = [];
    const call = (signal: AbortSignal, which: 'first' | 'second') => {
      sent.push(which);
      return request(60, 'slow', [], which)(signal);
    };
    expect(await hedged(call, { afterMs: 15, allow: () => false })).toBe('slow');
    expect(await hedged(call, { afterMs: 0 })).toBe('slow');
    expect(sent).toEqual(['first', 'first']);
  });

  it('may be asked about: sent on a yes, not on a no or a failed question', async () => {
    const answers: (() => Promise<boolean>)[] = [
      async () => true,
      async () => false,
      async () => {
        throw new Error('database');
      },
    ];
    const sent: string[][] = [];
    for (const allow of answers) {
      const which: string[] = [];
      sent.push(which);
      await hedged(
        (signal, copy) => {
          which.push(copy);
          return request(60, copy, [], copy)(signal);
        },
        { afterMs: 15, allow },
      );
    }
    expect(sent).toEqual([['first', 'second'], ['first'], ['first']]);
  });

  it('is not sent when the first request answers while the question is asked', async () => {
    const sent: string[] = [];
    const answer = await hedged(
      (signal, which) => {
        sent.push(which);
        return request(30, 'one', [], which)(signal);
      },
      { afterMs: 10, allow: () => sleep(60).then(() => true) },
    );
    await sleep(60);
    expect(answer).toBe('one');
    expect(sent).toEqual(['first']);
  });

  it('cancels both requests when the job is cancelled', async () => {
    const log: string[] = [];
    const abort = new AbortController();
    const pending = hedged((signal, which) => request(10_000, 'never', log, which)(signal), {
      afterMs: 15,
      signal: abort.signal,
    });
    await sleep(40);
    abort.abort();
    await expect(pending).rejects.toThrow('aborted');
    expect(log.sort()).toEqual(['first cancelled', 'second cancelled']);
  });
});

describe('a stalled image server', () => {
  const originalKey = process.env.META_API_KEY;
  let server: Server | null = null;
  afterEach(async () => {
    if (originalKey === undefined) delete process.env.META_API_KEY;
    else process.env.META_API_KEY = originalKey;
    server?.closeAllConnections();
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)));
    server = null;
  });

  it('the image comes from the second request, long before the first would time out', async () => {
    process.env.META_API_KEY = 'meta-test-key';
    const image = Buffer.from('second-request-image');
    let requests = 0;
    let firstClosed = false;
    server = createServer((req, res) => {
      const n = ++requests;
      req.resume();
      // The first request is never answered.
      if (n === 1) {
        res.on('close', () => (firstClosed = true));
        return;
      }
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }));
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const adapter = new MetaImageAdapter({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      timeoutMs: 20_000,
    });
    const started = Date.now();
    const result = await hedged(
      (signal) => adapter.generate({ prompt: 'a walker enemy' }, { signal }),
      { afterMs: 150 },
    );
    expect(result.image.equals(image)).toBe(true);
    expect(requests).toBe(2);
    expect(Date.now() - started).toBeLessThan(5000);
    await sleep(50);
    expect(firstClosed).toBe(true);
  });
});

describe('the runner’s second image requests', () => {
  const original = process.env.SPARKADE_IMAGE_SECOND_REQUEST_MS;
  afterEach(() => {
    if (original === undefined) delete process.env.SPARKADE_IMAGE_SECOND_REQUEST_MS;
    else process.env.SPARKADE_IMAGE_SECOND_REQUEST_MS = original;
  });
  type Runner = {
    imageSecondRequestAfterMs: number;
    activeSecondImageRequests: number;
    secondRequestIfLate<T>(
      signal: AbortSignal,
      call: (signal: AbortSignal) => Promise<T>,
      onSecond?: () => void,
    ): Promise<T>;
  };
  const runner = () =>
    new GenerationRunner({} as never, {} as never, {} as never, {} as never) as unknown as Runner;

  it('waits 45 s by default, and the wait can be set or turned off', () => {
    delete process.env.SPARKADE_IMAGE_SECOND_REQUEST_MS;
    expect(runner().imageSecondRequestAfterMs).toBe(IMAGE_SECOND_REQUEST_AFTER_MS);
    expect(IMAGE_SECOND_REQUEST_AFTER_MS).toBe(45_000);
    process.env.SPARKADE_IMAGE_SECOND_REQUEST_MS = '30000';
    expect(runner().imageSecondRequestAfterMs).toBe(30_000);
    process.env.SPARKADE_IMAGE_SECOND_REQUEST_MS = '0';
    expect(runner().imageSecondRequestAfterMs).toBe(0);
  });

  it('never has more than two second requests out at once, across all calls', async () => {
    process.env.SPARKADE_IMAGE_SECOND_REQUEST_MS = '20';
    const r = runner();
    const abort = new AbortController();
    let sent = 0;
    let seconds = 0;
    // Five image calls whose every request takes 80 ms.
    const calls = Array.from({ length: 5 }, () =>
      r.secondRequestIfLate(
        abort.signal,
        async () => {
          sent++;
          await sleep(80);
          return 'image';
        },
        () => seconds++,
      ),
    );
    await sleep(50);
    expect(seconds).toBe(2);
    expect(r.activeSecondImageRequests).toBe(2);
    expect(await Promise.all(calls)).toEqual(Array(5).fill('image'));
    expect(sent).toBe(7);
    expect(r.activeSecondImageRequests).toBe(0);
  });
});
