// A fixed list of requests to every side-effect-free route of the server's API
// (packages/server/src/api/routes.ts as it was at c2718d6) and the one
// normaliser used both to capture test/fixtures/routes-at-c2718d6.json (from
// a c2718d6 worktree, over HTTP) and to replay it against the current server
// (in-process, platformer2-switch-routes.test.ts). Pure: no imports from the
// server's source, so the capture ran the old code only.

export interface ReplayRequest {
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  /** JSON body (POST/PUT). `null` sends no body at all. */
  body?: unknown;
}

export interface ReplayResponse {
  status: number;
  contentType: string | null;
  /** Parsed JSON, or for non-JSON bodies { bytes, sha256 }. */
  body: unknown;
}

export interface RecordedResponse extends ReplayResponse {
  name: string;
  method: string;
  url: string;
}

export type Send = (request: ReplayRequest) => Promise<ReplayResponse>;

/** The archetype ids requestable at c2718d6 (ARCHETYPE_IDS there). */
export const ARCHETYPES_AT_C2718D6 = [
  'platformer',
  'shooter',
  'adventure',
  'hshooter',
  'fighter',
  'racing',
] as const;

const PROMPT = 'A ninja courier races across moonlit rooftops to deliver a secret letter.';

/** Requests that need nothing but a fresh data folder (goldens seeded). */
function readRequests(goldenIds: readonly string[], assetUrl: string | null): ReplayRequest[] {
  const get = (name: string, url: string): ReplayRequest => ({ name, method: 'GET', url });
  const firstGolden = goldenIds[0]!;
  const out: ReplayRequest[] = [
    get('settings', '/api/settings'),
    get('system info', '/api/system/info'),
    get('cloud registration', '/api/cloud/registration'),
    get('cloud registration (cached)', '/api/cloud/registration?cached=1'),
    get('games list', '/api/games'),
    ...goldenIds.flatMap((id) => [
      get(`game detail ${id}`, `/api/games/${id}`),
      get(`game partial ${id}`, `/api/games/${id}/partial`),
      get(`game scores ${id}`, `/api/games/${id}/scores`),
    ]),
    ...(assetUrl ? [get('golden asset', assetUrl)] : []),
    get('game asset, unknown name', `/api/games/${firstGolden}/assets/not-an-asset.png`),
    get('game detail, unknown id', '/api/games/g-unknown'),
    get('game partial, unknown id', '/api/games/g-unknown/partial'),
    get('game scores, unknown id', '/api/games/g-unknown/scores'),
    get('game asset, unknown game', '/api/games/g-unknown/assets/key-art.png'),
    get('job feed, unknown id', '/api/jobs/j-unknown/feed'),
    get('job asset, unknown id', '/api/jobs/j-unknown/assets/key-art.png'),
    get('job events, unknown id', '/api/jobs/j-unknown/events'),
    get('estimate', '/api/generation/estimate'),
    get('estimate photo', '/api/generation/estimate?photo=1'),
    ...[...ARCHETYPES_AT_C2718D6, 'platformer2', 'dragon'].flatMap((id) => [
      get(`estimate ${id}`, `/api/generation/estimate?archetype=${id}`),
      get(`estimate ${id} photo`, `/api/generation/estimate?archetype=${id}&photo=1`),
    ]),
    // Pi-only routes are not registered off a Pi: these record that 404.
    get('wifi status (not a Pi)', '/api/system/wifi/status'),
    get('update status (not a Pi)', '/api/system/update/status'),
    // Refusals and writes confined to the temp data folder.
    {
      name: 'publish golden (refused)',
      method: 'POST',
      url: `/api/games/${firstGolden}/publish`,
      body: {},
    },
    { name: 'publish unknown', method: 'POST', url: '/api/games/g-unknown/publish', body: {} },
    {
      name: 'retry golden (nothing to retry)',
      method: 'POST',
      url: `/api/games/${firstGolden}/retry`,
      body: {},
    },
    { name: 'retry unknown', method: 'POST', url: '/api/games/g-unknown/retry', body: {} },
    { name: 'delete unknown', method: 'DELETE', url: '/api/games/g-unknown' },
    {
      name: 'cloud pair (disabled)',
      method: 'POST',
      url: '/api/cloud/registration/pair',
      body: {},
    },
    { name: 'settings put, no body', method: 'PUT', url: '/api/settings', body: null },
    { name: 'transcribe, no audio', method: 'POST', url: '/api/transcribe', body: {} },
    {
      name: 'score, bad initials',
      method: 'POST',
      url: `/api/games/${firstGolden}/scores`,
      body: { initials: 'a', score: 5 },
    },
    {
      name: 'score, bad score',
      method: 'POST',
      url: `/api/games/${firstGolden}/scores`,
      body: { initials: 'ABC', score: -1 },
    },
    {
      name: 'score, valid',
      method: 'POST',
      url: `/api/games/${firstGolden}/scores`,
      body: { initials: 'ABC', score: 1234 },
    },
    get('game scores after a score', `/api/games/${firstGolden}/scores`),
    {
      name: 'score, unknown game',
      method: 'POST',
      url: '/api/games/g-unknown/scores',
      body: { initials: 'ABC', score: 1 },
    },
  ];
  return out;
}

/** POST /api/games requests, last (an accepted one starts a mock job). */
export const CREATE_REQUESTS: ReplayRequest[] = [
  {
    name: 'create, missing prompt',
    method: 'POST',
    url: '/api/games',
    body: { promptText: '', sourceKind: 'typed', idempotencyKey: 'ik-missing' },
  },
  {
    name: 'create, missing idempotency key',
    method: 'POST',
    url: '/api/games',
    body: { promptText: PROMPT, sourceKind: 'typed' },
  },
  {
    name: 'create, invalid requestedArchetype',
    method: 'POST',
    url: '/api/games',
    body: {
      promptText: PROMPT,
      sourceKind: 'typed',
      requestedArchetype: 'dragon',
      idempotencyKey: 'ik-dragon',
    },
  },
  {
    name: 'create, requestedArchetype platformer2',
    method: 'POST',
    url: '/api/games',
    body: {
      promptText: PROMPT,
      sourceKind: 'typed',
      requestedArchetype: 'platformer2',
      idempotencyKey: 'ik-platformer2',
    },
  },
  {
    name: 'create, prompt only (accepted)',
    method: 'POST',
    url: '/api/games',
    body: { promptText: PROMPT, sourceKind: 'typed', idempotencyKey: 'ik-prompt' },
  },
];

/**
 * Normalises only what must differ between two runs of the same code:
 * - game/job ids made at run time (`g-…`/`j-…` that are not golden ids) → `<id>`
 * - ISO timestamps → `<time>`
 * - /api/system/info: buildCommit (the checkout's HEAD), instanceId (random per
 *   boot), ip, diskFreeBytes/diskTotalBytes, dataDir (the temp folder) →
 *   `<buildCommit>`, `<instanceId>`, `<ip>`, `<bytes>`, `<dataDir>`
 * - any string containing the temp data folder path → that path as `<dataDir>`
 * Nothing else is touched: every other value, key, status and content type
 * is compared as is.
 */
export function normalise(
  recorded: RecordedResponse,
  context: { dataDir: string; goldenIds: readonly string[] },
): RecordedResponse {
  const golden = new Set(context.goldenIds);
  const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
  const runId = /^[gj]-[A-Za-z0-9_-]{6,}$/;
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      if (iso.test(value)) return '<time>';
      if (runId.test(value) && !golden.has(value) && !/unknown$/.test(value)) return '<id>';
      return context.dataDir && value.includes(context.dataDir)
        ? value.split(context.dataDir).join('<dataDir>')
        : value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value;
  };
  let body = walk(recorded.body);
  if (recorded.url === '/api/system/info' && body && typeof body === 'object') {
    body = {
      ...(body as Record<string, unknown>),
      buildCommit: '<buildCommit>',
      instanceId: '<instanceId>',
      ip: '<ip>',
      diskFreeBytes: '<bytes>',
      diskTotalBytes: '<bytes>',
      dataDir: '<dataDir>',
    };
  }
  return { ...recorded, url: walk(recorded.url) as string, body };
}

/** Golden ids, in list order, from GET /api/games. */
export function goldenIdsOf(list: unknown): string[] {
  return (Array.isArray(list) ? list : [])
    .filter((item: { golden?: boolean }) => item.golden)
    .map((item: { id: string }) => item.id);
}

/**
 * Replays the whole list through `send` and returns the normalised responses.
 * `assetUrl` picks one existing golden asset (by the caller's look at the
 * data folder) so the asset route's headers are covered.
 */
export async function replayRoutes(
  send: Send,
  context: { dataDir: string; assetUrl: (goldenIds: string[]) => string | null },
): Promise<{ responses: RecordedResponse[]; goldenIds: string[] }> {
  const list = await send({ name: 'games list', method: 'GET', url: '/api/games' });
  const goldenIds = goldenIdsOf(list.body);
  const requests = [...readRequests(goldenIds, context.assetUrl(goldenIds)), ...CREATE_REQUESTS];
  const responses: RecordedResponse[] = [];
  for (const request of requests) {
    const response = await send(request);
    responses.push(
      normalise(
        { name: request.name, method: request.method, url: request.url, ...response },
        { dataDir: context.dataDir, goldenIds },
      ),
    );
  }
  return { responses, goldenIds };
}

/** Body → JSON when the content type says so; otherwise its size and hash. */
export function decodeBody(
  contentType: string | null,
  raw: Buffer,
  sha256: (data: Buffer) => string,
): unknown {
  if (contentType?.includes('json')) {
    try {
      return JSON.parse(raw.toString('utf8'));
    } catch {
      return { unparsedJson: raw.toString('utf8') };
    }
  }
  if (raw.length === 0) return null;
  return { bytes: raw.length, sha256: sha256(raw) };
}
