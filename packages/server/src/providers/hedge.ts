// A second copy of a request that is late.
//
// Now and then an image request hangs at the provider: in 79 calls across
// five live games most answered in 10 to 45 s (median 26 s), two took 56 and
// 60 s, and one never answered and was cut off at its 120 s limit, which held
// the whole job up for two minutes. Cutting every request off sooner would
// throw away the slow ones that were about to answer, so a late request is
// left running and the same request is sent once more beside it. Whichever
// answers first is used and the other is cancelled.
import { AsyncLocalStorage } from 'node:async_hooks';

export interface HedgeOptions {
  /** How long the first request may run before the second is sent (ms). */
  afterMs: number;
  /** Cancels both requests. */
  signal?: AbortSignal;
  /** Asked when the first request is late: false, or a question that fails,
   * leaves it to run alone. */
  allow?: () => boolean | Promise<boolean>;
  /** The second request has been sent. */
  onSecond?: () => void;
}

/** Runs `call`, and once more beside it if it has not answered after
 * `afterMs`. Resolves with the first answer and cancels the other request
 * through its signal. A request that fails while the other is still running
 * is waited out; with both failed, the first request's error is thrown. A
 * request that fails before the second was sent is not sent again here: the
 * caller's own retries deal with errors. */
export function hedged<T>(
  call: (signal: AbortSignal, which: 'first' | 'second') => Promise<T>,
  options: HedgeOptions,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const controllers: AbortController[] = [];
    let running = 0;
    let done = false;
    const errors: { first?: { error: unknown }; second?: { error: unknown } } = {};
    // Whose key a request is sent with and which spending limits it passes are
    // known from where it was made (base.ts, request-policy.ts). The second is
    // made from a timer, and must have the first one's.
    const asTheFirst = AsyncLocalStorage.snapshot();
    const sendSecond = () => {
      // The first may have answered while the question was being asked.
      if (done || options.signal?.aborted) return;
      options.onSecond?.();
      start('second');
    };
    const askForSecond = () => {
      if (done || options.signal?.aborted) return;
      const allowed = options.allow?.() ?? true;
      if (typeof allowed === 'boolean') {
        if (allowed) sendSecond();
      } else
        allowed.then(
          (yes) => {
            if (yes) sendSecond();
          },
          () => {},
        );
    };
    const late =
      options.afterMs > 0 && Number.isFinite(options.afterMs)
        ? setTimeout(() => asTheFirst(askForSecond), options.afterMs)
        : undefined;
    const onAbort = () => {
      for (const controller of controllers) controller.abort();
    };
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(late);
      options.signal?.removeEventListener('abort', onAbort);
      settle();
    };
    const start = (which: 'first' | 'second') => {
      const controller = new AbortController();
      controllers.push(controller);
      running++;
      let request: Promise<T>;
      try {
        request = call(controller.signal, which);
      } catch (error) {
        request = Promise.reject(error);
      }
      request.then(
        (value) => {
          running--;
          finish(() => {
            // The other request is no longer wanted.
            for (const other of controllers) if (other !== controller) other.abort();
            resolve(value);
          });
        },
        (error: unknown) => {
          running--;
          errors[which] = { error };
          // Nothing else is running: with the second never sent this is the
          // first request failing outright, which is the caller's to retry.
          if (running === 0) finish(() => reject((errors.first ?? errors.second)!.error));
        },
      );
    };
    options.signal?.addEventListener('abort', onAbort);
    start('first');
  });
}
