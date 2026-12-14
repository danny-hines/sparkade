// Image-edit models outside the server's own image configuration: one picture
// and an instruction in, one picture out. A model is named `<provider>:<model
// id>` (for example `google:gemini-nano-banana-3`), and each provider is one
// entry in IMAGE_EDIT_PROVIDERS, so a new one is added here and nowhere else.
//
// | provider     | key                  | sends the picture to                    |
// | ------------ | -------------------- | --------------------------------------- |
// | `google`     | `GEMINI_API_KEY`     | Google's Gemini API, not stored there   |
// | `openrouter` | `OPENROUTER_API_KEY` | OpenRouter, and the host it routes to   |
//
// Every answer is resized to the size that was asked for, as the server's own
// image adapter does, and carries what the call cost when that is known.
import sharp from 'sharp';
import { ProviderAuthError, ProviderHttpError, ProviderNetworkError } from './base';
import { providerRequestPolicy } from './request-policy';

export interface ImageEditRequest {
  prompt: string;
  /** The picture to edit (PNG). */
  image: Buffer;
  /** The size of the answer, in pixels. */
  width: number;
  height: number;
  /** The named resolution asked of a model that takes one (`2K`, `4K`).
   * Default IMAGE_EDIT_SIZE. */
  imageSize?: string;
}

export interface ImageEditAnswer {
  /** A PNG of exactly the requested size. */
  png: Buffer;
  /** What the call cost, or null when the provider gave nothing to tell by. */
  costUsd: number | null;
}

export interface ImageEditCallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}

export interface ImageEditProvider {
  id: string;
  /** The environment variable that holds its API key. */
  keyEnv: string;
  /** Where a picture sent through it goes, for the settings help. */
  sendsTo: string;
  edit(
    model: string,
    request: ImageEditRequest,
    options?: ImageEditCallOptions,
  ): Promise<ImageEditAnswer>;
}

/** A parsed `<provider>:<model id>`. */
export interface ImageEditModel {
  /** `<provider>:<model id>`, as written. */
  id: string;
  provider: string;
  model: string;
}

/** The resolution asked of a model that takes a named size. A hero board is
 * 1536 by 1024, so 2K is the smallest size that does not shrink it. */
export const IMAGE_EDIT_SIZE = '2K';
const DEFAULT_TIMEOUT_MS = 300_000;

const nearestAspect = (width: number, height: number, choices: readonly string[]): string => {
  const ratio = width / height;
  const value = (choice: string) => {
    const [w, h] = choice.split(':').map(Number);
    return w! / h!;
  };
  return choices.reduce((best, next) =>
    Math.abs(value(next) - ratio) < Math.abs(value(best) - ratio) ? next : best,
  );
};

const toRequestedSize = (raw: Buffer, request: ImageEditRequest): Promise<Buffer> =>
  sharp(raw)
    .resize(request.width, request.height, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();

/** One POST with a JSON body, with the provider error classes the pipeline's
 * retries read: a bad key is an auth error, a dropped connection a network
 * error, anything else an HTTP error (429 and 5xx count as worth retrying). */
async function postJson(
  name: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: ImageEditCallOptions,
): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const payload = JSON.stringify(body);
  // A host's spend policy (cloud generation) sees this request like any
  // other provider call: it may refuse it before anything is sent.
  const settle = await providerRequestPolicy.getStore()?.(url, payload, { timeoutMs });
  let sent = false;
  try {
    sent = true;
    const answer = await sendJson(name, url, headers, payload, timeoutMs, fetchImpl, options);
    await settle?.(answer);
    return answer;
  } finally {
    await (sent ? settle?.finish?.() : settle?.cancel?.());
  }
}

async function sendJson(
  name: string,
  url: string,
  headers: Record<string, string>,
  payload: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
  options: ImageEditCallOptions,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: payload,
      signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) throw new ProviderHttpError(`${name}: no answer in time`, 408, null, '');
    throw new ProviderNetworkError(
      `${name}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const text = await response.text().catch(() => '');
  if (!response.ok) {
    const message = `${name}: ${response.status} ${errorMessage(text)}`.trim();
    if (response.status === 401 || response.status === 403) throw new ProviderAuthError(message);
    const retryAfter = Number(response.headers.get('retry-after'));
    throw new ProviderHttpError(
      message,
      response.status,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
      text.slice(0, 2000),
    );
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${name}: the image response was not JSON`);
  }
}

function errorMessage(text: string): string {
  try {
    const body = JSON.parse(text) as { error?: { message?: unknown } | string; message?: unknown };
    const message =
      typeof body.error === 'string' ? body.error : (body.error?.message ?? body.message);
    if (typeof message === 'string') return message.slice(0, 300);
  } catch {
    // Not JSON: show the start of what came back.
  }
  return text.slice(0, 300);
}

function requireKey(provider: ImageEditProvider, options: ImageEditCallOptions): string {
  const key = (options.env ?? process.env)[provider.keyEnv]?.trim();
  if (!key) throw new ProviderAuthError(`${provider.id}: ${provider.keyEnv} is not set`);
  return key;
}

// ---- Google (the Gemini API's interactions endpoint) -------------------------
// https://ai.google.dev/gemini-api/docs/image-generation, read 2026-12-12.

export const GOOGLE_IMAGE_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GOOGLE_API_REVISION = '2026-05-20';
const GOOGLE_ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];

/** Google's published prices (USD, paid tier, 2026-12-12). A picture is priced
 * by its size; what is sent and any thinking or text that comes back are
 * priced by the token. A model that is not listed is not costed. */
export const GOOGLE_IMAGE_PRICING: Readonly<
  Record<string, { perImage: Record<string, number>; inputPerM: number; textOutputPerM: number }>
> = {
  'gemini-nano-banana-3': {
    perImage: { '1K': 0.0336, '2K': 0.0504, '4K': 0.113, '8K': 0.3402 },
    inputPerM: 1.5,
    textOutputPerM: 7.5,
  },
};

type GoogleUsage = {
  total_input_tokens?: number;
  total_thought_tokens?: number;
  output_tokens_by_modality?: { modality?: string; tokens?: number }[];
};
type GoogleInteraction = {
  status?: string;
  steps?: { type?: string; content?: { type?: string; data?: string; text?: string }[] }[];
  errors?: { message?: string }[];
  usage?: GoogleUsage;
};

/** The cost of one Google image answer at `imageSize`: the picture, plus
 * the tokens that were sent, thought and written as text. Null for a model
 * or a size with no listed price. */
export function googleImageCost(
  model: string,
  usage: GoogleUsage | undefined,
  imageSize: string = IMAGE_EDIT_SIZE,
): number | null {
  const price = GOOGLE_IMAGE_PRICING[model];
  const perImage = price?.perImage[imageSize];
  if (!price || perImage === undefined) return null;
  const count = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  const text = (usage?.output_tokens_by_modality ?? [])
    .filter((entry) => entry.modality !== 'image')
    .reduce((sum, entry) => sum + count(entry.tokens), 0);
  return (
    perImage +
    (count(usage?.total_input_tokens) / 1_000_000) * price.inputPerM +
    ((count(usage?.total_thought_tokens) + text) / 1_000_000) * price.textOutputPerM
  );
}

const google: ImageEditProvider = {
  id: 'google',
  keyEnv: 'GEMINI_API_KEY',
  sendsTo: "Google's Gemini API (asked not to store the request)",
  async edit(model, request, options = {}) {
    const key = requireKey(google, options);
    const body = (await postJson(
      `Google ${model}`,
      GOOGLE_IMAGE_URL,
      { 'x-goog-api-key': key, 'api-revision': GOOGLE_API_REVISION },
      {
        model,
        input: [
          { type: 'text', text: request.prompt },
          { type: 'image', mime_type: 'image/png', data: request.image.toString('base64') },
        ],
        response_format: {
          type: 'image',
          mime_type: 'image/png',
          aspect_ratio: nearestAspect(request.width, request.height, GOOGLE_ASPECTS),
          image_size: request.imageSize ?? IMAGE_EDIT_SIZE,
        },
        // Google keeps a stored interaction for up to 55 days; this one is
        // a player's picture and is never read back, so it is not stored.
        store: false,
      },
      options,
    )) as GoogleInteraction | null;
    const data = (body?.steps ?? [])
      .filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content ?? [])
      .find((part) => part.type === 'image' && typeof part.data === 'string')?.data;
    if (!data) {
      const said =
        body?.errors?.[0]?.message ??
        (body?.steps ?? [])
          .flatMap((step) => step.content ?? [])
          .find((part) => typeof part.text === 'string')?.text ??
        `status ${body?.status ?? 'unknown'}`;
      throw new Error(`Google ${model}: the image response held no image (${said.slice(0, 200)})`);
    }
    return {
      png: await toRequestedSize(Buffer.from(data, 'base64'), request),
      costUsd: googleImageCost(model, body?.usage, request.imageSize),
    };
  },
};

// ---- OpenRouter (any image model it hosts) ------------------------------------

export const OPENROUTER_IMAGE_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_ASPECTS = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'];

const openrouter: ImageEditProvider = {
  id: 'openrouter',
  keyEnv: 'OPENROUTER_API_KEY',
  sendsTo: 'OpenRouter, and the host it routes the model to',
  async edit(model, request, options = {}) {
    const key = requireKey(openrouter, options);
    const body = (await postJson(
      `OpenRouter ${model}`,
      OPENROUTER_IMAGE_URL,
      { authorization: `Bearer ${key}` },
      {
        model,
        modalities: ['image', 'text'],
        image_config: {
          aspect_ratio: nearestAspect(request.width, request.height, OPENROUTER_ASPECTS),
          image_size: request.imageSize ?? IMAGE_EDIT_SIZE,
        },
        usage: { include: true },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: request.prompt },
              {
                type: 'image_url',
                image_url: { url: `data:image/png;base64,${request.image.toString('base64')}` },
              },
            ],
          },
        ],
      },
      options,
    )) as {
      error?: { message?: string };
      usage?: { cost?: number };
      choices?: {
        message?: { content?: string | null; images?: { image_url?: { url?: string } }[] };
      }[];
    } | null;
    if (body?.error)
      throw new Error(`OpenRouter ${model}: ${body.error.message ?? 'the call failed'}`);
    const url = body?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (!url)
      throw new Error(
        `OpenRouter ${model}: the image response held no image (${String(
          body?.choices?.[0]?.message?.content ?? '',
        ).slice(0, 200)})`,
      );
    return {
      png: await toRequestedSize(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'), request),
      costUsd: typeof body?.usage?.cost === 'number' ? body.usage.cost : null,
    };
  },
};

// ---- The registry -------------------------------------------------------------

export const IMAGE_EDIT_PROVIDERS: Readonly<Record<string, ImageEditProvider>> = {
  google,
  openrouter,
};
export const IMAGE_EDIT_PROVIDER_IDS: readonly string[] = Object.keys(IMAGE_EDIT_PROVIDERS);

/** Reads `<provider>:<model id>`. Throws, naming the known providers, for a
 * value with no provider, an unknown one, or no model id. */
export function parseImageEditModel(value: string): ImageEditModel {
  const text = value.trim();
  const at = text.indexOf(':');
  const provider = at > 0 ? text.slice(0, at) : '';
  const model = at > 0 ? text.slice(at + 1).trim() : '';
  if (!Object.hasOwn(IMAGE_EDIT_PROVIDERS, provider) || !model)
    throw new Error(
      `an image model is written <provider>:<model id>, with a provider of ` +
        `${IMAGE_EDIT_PROVIDER_IDS.join(' or ')} (got ${JSON.stringify(value)})`,
    );
  return { id: `${provider}:${model}`, provider, model };
}

/** Whether the key the model's provider needs is set. */
export function imageEditKeySet(
  model: ImageEditModel,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return !!env[IMAGE_EDIT_PROVIDERS[model.provider]!.keyEnv]?.trim();
}

/** What one hero image edit by the model is expected to cost, for an
 * estimate shown before a game is made, or null when nothing is known. For a
 * Google model: the listed price of the picture plus what the picture sent
 * and the model's thinking added on average in a live game (2026-12-12). */
export function imageEditExpectedCost(model: ImageEditModel): number | null {
  if (model.provider !== 'google') return null;
  const perImage = GOOGLE_IMAGE_PRICING[model.model]?.perImage[IMAGE_EDIT_SIZE];
  return perImage === undefined ? null : perImage + 0.0125;
}

/** What one level's terrain painting by the model is expected to cost at
 * `imageSize`, or null when nothing is known. For a Google model: the listed
 * price of the picture plus what the block picture sent and the model's
 * thinking added in the 2026-12-13 trials (2 cents). */
export function terrainPaintExpectedCost(model: ImageEditModel, imageSize: string): number | null {
  if (model.provider !== 'google') return null;
  const perImage = GOOGLE_IMAGE_PRICING[model.model]?.perImage[imageSize];
  return perImage === undefined ? null : perImage + 0.02;
}

/** One image edit by the named model. */
export function editImageWith(
  model: ImageEditModel,
  request: ImageEditRequest,
  options?: ImageEditCallOptions,
): Promise<ImageEditAnswer> {
  return IMAGE_EDIT_PROVIDERS[model.provider]!.edit(model.model, request, options);
}

/** One image edit, asked again when the call timed out, was rate limited, hit
 * a server error or the network, or came back without a picture (the same
 * rule as the server's own image calls), up to `maxRetries` more times.
 * `onAttempt` hears of every call that got an answer or failed, for the cost
 * ledger. A bad key and any other failure are thrown as they are; once
 * `signal` is aborted nothing more is sent and the call rejects. */
export async function editImageWithRetries(
  model: ImageEditModel,
  request: ImageEditRequest,
  options: {
    signal: AbortSignal;
    maxRetries: number;
    timeoutMs?: number;
    /** Runs each call, e.g. inside a place in a queue. */
    slot?: <T>(call: () => Promise<T>) => Promise<T>;
    onAttempt?: (attempt: { costUsd: number | null; failed: boolean }) => void;
    edit?: typeof editImageWith;
    wait?: (ms: number, signal: AbortSignal) => Promise<void>;
  },
): Promise<Buffer> {
  const edit = options.edit ?? editImageWith;
  const slot = options.slot ?? ((call) => call());
  const wait =
    options.wait ??
    ((ms, signal) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        });
      }));
  for (let attempt = 0; ; attempt++) {
    if (options.signal.aborted) throw new Error('aborted');
    try {
      const answer = await slot(() =>
        edit(model, request, {
          signal: options.signal,
          ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
        }),
      );
      options.onAttempt?.({ costUsd: answer.costUsd, failed: false });
      return answer.png;
    } catch (error) {
      if (options.signal.aborted) throw error;
      options.onAttempt?.({ costUsd: 0, failed: true });
      const again =
        error instanceof ProviderNetworkError ||
        (error instanceof ProviderHttpError && error.transient) ||
        (error instanceof Error && /image response/i.test(error.message));
      if (!again || attempt >= options.maxRetries) throw error;
      const retryAfter =
        error instanceof ProviderHttpError && error.retryAfterS ? error.retryAfterS * 1000 : 0;
      await wait(
        Math.max(retryAfter, 1000 * Math.pow(3, attempt)) + Math.random() * 500,
        options.signal,
      );
    }
  }
}
