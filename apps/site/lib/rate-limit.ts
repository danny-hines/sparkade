import { createHash } from 'node:crypto';
import { getSql, type Sql } from './db';
import { siteEnvironment } from './environment';

export class RateLimitError extends Error {}

export async function ensureRateLimitSchema(sql: Sql = getSql()) {
  await sql`CREATE TABLE IF NOT EXISTS site_request_limits (
    environment TEXT NOT NULL,
    bucket TEXT NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    requests INTEGER NOT NULL,
    PRIMARY KEY (environment, bucket))`;
}

let schema: Promise<void> | undefined;
function ensureSchema(sql?: Sql) {
  if (sql) return ensureRateLimitSchema(sql);
  return (schema ??= ensureRateLimitSchema().catch((error) => {
    schema = undefined;
    throw error;
  }));
}

/** The caller's network. Only Vercel's own header is trusted; elsewhere everyone shares one key. */
export function requestNetwork(headers: Headers): string {
  return process.env.VERCEL ? (headers.get('x-vercel-forwarded-for') ?? 'anonymous') : 'anonymous';
}

function hashed(name: string, network: string) {
  return createHash('sha256').update(`${name}:${network}`).digest('hex');
}

/** Per-minute limits on an open endpoint: one shared by everyone, one per network. */
export async function limitRequests(name: string, network: string, client?: Sql): Promise<void> {
  await ensureSchema(client);
  const sql = client ?? getSql();
  const environment = siteEnvironment();
  // The shared limit goes first: it bounds how many per-network rows can be made.
  for (const [bucket, limit] of [
    [`${name}:global`, 200],
    [hashed(name, network), 20],
  ] as const) {
    const rows = await sql`
      INSERT INTO site_request_limits AS l (environment, bucket, window_start, requests)
      VALUES (${environment}, ${bucket}, date_trunc('minute', clock_timestamp()), 1)
      ON CONFLICT (environment, bucket) DO UPDATE
      SET window_start = EXCLUDED.window_start,
          requests = CASE WHEN l.window_start < EXCLUDED.window_start THEN 1 ELSE l.requests + 1 END
      WHERE l.window_start < EXCLUDED.window_start OR l.requests < ${limit}
      RETURNING requests`;
    if (!rows.length)
      throw new RateLimitError('Too many attempts. Please wait a minute and try again.');
  }
  await sql`DELETE FROM site_request_limits
    WHERE environment = ${environment} AND window_start < clock_timestamp() - INTERVAL '1 day'`;
}

/** Wrong guesses allowed from one network before it has to wait. */
export const GUESS_WINDOW_MINUTES = 10;

/**
 * Takes one of a network's guesses at a secret, or returns false when none are
 * left. The guess is spent before it is checked, so a burst of simultaneous
 * tries cannot get past the limit. Give it back with `forgiveGuesses` when the
 * guess was right.
 */
export async function takeGuess(
  name: string,
  network: string,
  limit: number,
  client?: Sql,
): Promise<boolean> {
  await ensureSchema(client);
  const sql = client ?? getSql();
  const rows = await sql`
    INSERT INTO site_request_limits AS l (environment, bucket, window_start, requests)
    VALUES (${siteEnvironment()}, ${hashed(name, network)}, clock_timestamp(), 1)
    ON CONFLICT (environment, bucket) DO UPDATE
    SET window_start = CASE WHEN l.window_start < clock_timestamp() - make_interval(mins => ${GUESS_WINDOW_MINUTES})
          THEN clock_timestamp() ELSE l.window_start END,
        requests = CASE WHEN l.window_start < clock_timestamp() - make_interval(mins => ${GUESS_WINDOW_MINUTES})
          THEN 1 ELSE l.requests + 1 END
    WHERE l.window_start < clock_timestamp() - make_interval(mins => ${GUESS_WINDOW_MINUTES})
       OR l.requests < ${limit}
    RETURNING requests`;
  return rows.length > 0;
}

export async function forgiveGuesses(name: string, network: string, client?: Sql) {
  const sql = client ?? getSql();
  await sql`DELETE FROM site_request_limits
    WHERE environment = ${siteEnvironment()} AND bucket = ${hashed(name, network)}`;
}
