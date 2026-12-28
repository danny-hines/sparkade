import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import type { Sql } from '../lib/db';
import { createLocalPgClient, randomTestSchema } from './pg-sql';
const context = vi.hoisted(() => ({
  sql: null as unknown as Sql,
  blobs: new Map<string, unknown>(),
  cookies: new Map<string, string>(),
}));
vi.mock('../lib/db', () => ({ getSql: () => context.sql }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      context.cookies.has(name) ? { value: context.cookies.get(name)! } : undefined,
  }),
}));
vi.mock('../lib/generation/storage', () => ({
  writePrivate: async (path: string, value: unknown) => {
    context.blobs.set(path, structuredClone(value));
    return path;
  },
  readPrivate: async (path: string) => structuredClone(context.blobs.get(path)),
  readOptionalPrivate: async (path: string) => structuredClone(context.blobs.get(path) ?? null),
}));
import { ensureProfile, overallBudget, settings } from '../lib/arcade';
import { ensureArcadeSchema } from '../lib/arcade-schema';
import { creationProblem } from '../lib/creation-access';
import {
  createFriendLink,
  findFriendLink,
  FriendLinkError,
  friendLinkFor,
  getFriendLink,
  listFriendLinks,
  replaceFriendLink,
  turnOffFriendLink,
  updateFriendLink,
} from '../lib/friend-links';
import { forgiveGuesses, limitRequests, takeGuess } from '../lib/rate-limit';
import { getSiteMember, LINK_COOKIE } from '../lib/site-access';
import { createWebsiteGame, releaseWebsiteHold, retryWebsiteGame } from '../lib/website-generation';

const url = process.env.SPARKADE_PGTEST_URL ?? '';
const enabled =
  process.env.SPARKADE_PGTEST_ALLOW_WRITE === '1' &&
  Boolean(url) &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
const schema = randomTestSchema('links_test');
const ENV = 'links-test';
let pool: Pool;
beforeAll(async () => {
  if (!enabled) return;
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_CREDIT_ENV', ENV);
  pool = new Pool({ connectionString: url, options: `-c search_path=${schema},public`, max: 20 });
  await pool.query(`CREATE SCHEMA ${schema}`);
  context.sql = createLocalPgClient(pool) as Sql;
  await ensureArcadeSchema();
}, 60000);
afterAll(async () => {
  if (pool) {
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    await pool.end();
  }
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv('SPARKADE_CREDIT_ENV', ENV);
  vi.stubEnv('SPARKADE_INVITE_CODE_SECRET', 's'.repeat(32));
  context.cookies.clear();
  await pool.query(
    'TRUNCATE arcade_generations,arcade_profiles,arcade_settings,arcade_spend,public_games,generation_jobs,friend_links,admin_audit_events CASCADE',
  );
  await settings();
  await context.sql`UPDATE arcade_settings SET enabled=TRUE,game_cap=5,daily_cap=50,total_cap=400 WHERE environment=${ENV}`;
});
async function link(limitUsd = 5, expiresOn = '', label = 'Mom') {
  const { id, code } = await createFriendLink({ label, limitUsd, expiresOn }, 'admin');
  return { id, code, user: `link:${id}` };
}
async function game(user: string) {
  const id = await createWebsiteGame(user, 'A friendly moon race', 'racing', randomUUID());
  const [row] = await context.sql`SELECT job_id FROM arcade_generations WHERE game_id=${id}`;
  return String(row.job_id);
}
async function spend(jobId: string, usd: number, settled = true) {
  await context.sql`INSERT INTO arcade_spend(id,environment,job_id,reserved,charged)
    VALUES(${randomUUID()},${ENV},${jobId},${usd},${settled ? usd : null})`;
}
async function finish(jobId: string) {
  await context.sql`UPDATE generation_jobs SET status='done' WHERE id=${jobId}`;
  await context.sql`UPDATE arcade_generations SET settlement='captured' WHERE job_id=${jobId}`;
}
async function fail(jobId: string) {
  await context.sql`UPDATE generation_jobs SET status='failed' WHERE id=${jobId}`;
  await context.sql`UPDATE arcade_generations SET input_review='approved' WHERE job_id=${jobId}`;
  await releaseWebsiteHold(jobId);
}
const expire = (id: string) =>
  context.sql`UPDATE friend_links SET expires_at=now()-interval '1 second' WHERE id=${id}`;
const problem = async (user: string) =>
  creationProblem(await ensureProfile(user), await settings());

describe.skipIf(!enabled)('friend links against real PostgreSQL', () => {
  it('opens for whoever has the code, and shows the admin the code again', async () => {
    const { id, code } = await link();
    expect(await findFriendLink(code.toLowerCase())).toEqual({ id, label: 'Mom' });
    expect(await findFriendLink('ABCD-EFGH-JKMN-PQRS')).toBeNull();
    expect((await listFriendLinks())[0]).toMatchObject({
      id,
      code,
      status: 'active',
      gamesLeft: 5,
    });
    const [row] = await context.sql`SELECT * FROM friend_links`;
    expect(JSON.stringify(row)).not.toContain(code);
    vi.stubEnv('SPARKADE_INVITE_CODE_SECRET', 'x'.repeat(32));
    expect((await listFriendLinks())[0].code).toBeNull();
    expect(await findFriendLink(code)).toEqual({ id, label: 'Mom' });
    vi.stubEnv('SPARKADE_CREDIT_ENV', 'elsewhere');
    expect(await findFriendLink(code)).toBeNull();
    expect(await listFriendLinks()).toEqual([]);
  });

  it('signs in from the cookie until the link is turned off or replaced', async () => {
    const { id, code, user } = await link();
    context.cookies.set(LINK_COOKIE, code);
    expect(await getSiteMember()).toEqual({
      userId: user,
      admin: false,
      link: { id, label: 'Mom' },
    });
    const next = await replaceFriendLink(id, 'admin');
    expect(await getSiteMember()).toBeNull();
    context.cookies.set(LINK_COOKIE, next);
    expect((await getSiteMember())?.userId).toBe(user);
    await turnOffFriendLink(id, 'admin');
    expect(await getSiteMember()).toBeNull();
    context.cookies.set(LINK_COOKIE, await replaceFriendLink(id, 'admin'));
    expect((await getSiteMember())?.userId).toBe(user);
  });

  it('counts what games really cost, and an unfinished one as at least a typical game', async () => {
    const { user } = await link(5);
    const job = await game(user);
    expect(await friendLinkFor(user)).toMatchObject({ spentUsd: 1, gamesLeft: 4, gamesActive: 1 });
    await spend(job, 1.2);
    await spend(job, 0.3, false); // Not billed yet, so counted at what was set aside.
    expect(await friendLinkFor(user)).toMatchObject({ spentUsd: 1.5, gamesLeft: 4 });
    await finish(job);
    expect(await friendLinkFor(user)).toMatchObject({
      spentUsd: 1.5,
      gamesMade: 1,
      gamesActive: 0,
    });
    const cheap = await game(user);
    await spend(cheap, 0.4);
    await finish(cheap);
    expect((await friendLinkFor(user))!.spentUsd).toBeCloseTo(1.9);
  });

  it('never counts a failed attempt, even after a retry that works', async () => {
    const { user } = await link(2);
    const job = await game(user);
    await spend(job, 1.7);
    await fail(job);
    expect(await friendLinkFor(user)).toMatchObject({ spentUsd: 0, gamesLeft: 2 });
    await retryWebsiteGame(user, job);
    expect(await friendLinkFor(user)).toMatchObject({ spentUsd: 1, gamesLeft: 1 });
    await spend(job, 0.6);
    await finish(job);
    expect((await friendLinkFor(user))!.spentUsd).toBeCloseTo(0.6);
    // The site as a whole still paid for all of it.
    expect((await overallBudget()).left).toBeCloseTo(47.7);
  });

  it('lets the last game run over, then stops new games until money is added', async () => {
    const { id, user } = await link(1);
    const job = await game(user);
    await expect(game(user)).rejects.toThrow('all the games');
    await spend(job, 1.4);
    await finish(job);
    expect(await friendLinkFor(user)).toMatchObject({ status: 'used-up', gamesLeft: 0 });
    expect(await problem(user)).toContain('all the games');
    await updateFriendLink(id, { label: 'Mom', limitUsd: 3, expiresOn: '' }, 'admin');
    expect(await friendLinkFor(user)).toMatchObject({ status: 'active', gamesLeft: 2 });
    expect(await problem(user)).toBeNull();
    await game(user);
  });

  it('agrees with its own games-left count at every balance', async () => {
    const { user } = await link(3);
    const first = await game(user);
    await finish(first);
    for (const cost of [0, 1.49, 1.51, 2.49, 2.51, 3, 4]) {
      await context.sql`DELETE FROM arcade_spend`;
      await spend(first, cost);
      const left = (await friendLinkFor(user))!.gamesLeft;
      const attempt = await game(user).catch(() => null);
      expect(attempt !== null, `after $${cost}`).toBe(left > 0);
      if (attempt) await fail(attempt);
    }
  });

  it('does not let simultaneous games share the last dollar', async () => {
    const { user } = await link(2);
    const attempts = await Promise.allSettled(Array.from({ length: 6 }, () => game(user)));
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(2);
  });

  it.each(['expired', 'off'] as const)('refuses new games and retries when %s', async (state) => {
    const { id, code, user } = await link();
    const job = await game(user);
    await fail(job);
    if (state === 'expired') await expire(id);
    else await turnOffFriendLink(id, 'admin');
    expect((await getFriendLink(id))!.status).toBe(state);
    await expect(game(user)).rejects.toThrow('link');
    await expect(retryWebsiteGame(user, job)).rejects.toThrow('link');
    // An expired link still opens its library; a link that is off opens nothing.
    expect(Boolean(await findFriendLink(code))).toBe(state === 'expired');
  });

  it('refuses a friend ID with no link, and never limits the admin by one', async () => {
    await expect(game('link:made-up')).rejects.toThrow('no longer works');
    for (let i = 0; i < 3; i++) await finish(await game('admin'));
    expect(await problem('admin')).toBeNull();
  });

  it('stops everyone when the day or the total runs out', async () => {
    const { user } = await link(100);
    const job = await game(user);
    await spend(job, 3);
    await finish(job);
    await context.sql`UPDATE arcade_settings SET daily_cap=3.5`;
    await expect(game(user)).rejects.toThrow('try again tomorrow');
    await expect(game('admin')).rejects.toThrow('try again tomorrow');
    await context.sql`UPDATE arcade_settings SET daily_cap=50,total_cap=3.5`;
    await expect(game('admin')).rejects.toThrow('for now');
  });

  it('treats the expiry date as the last day it works', async () => {
    const { id } = await link(5, '2030-07-04');
    expect(await getFriendLink(id)).toMatchObject({ status: 'active', expiresOn: '2030-07-04' });
    const [row] = await context.sql`SELECT expires_at FROM friend_links`;
    expect(new Date(row.expires_at).toISOString()).toBe('2030-07-05T07:00:00.000Z');
    await updateFriendLink(id, { label: 'Mom', limitUsd: 5, expiresOn: '' }, 'admin');
    expect((await getFriendLink(id))!.expiresOn).toBeNull();
  });

  it('refuses bad input and unknown links without changing anything', async () => {
    const good = { label: 'Mom', limitUsd: 5, expiresOn: '' };
    for (const bad of [
      { label: '  ' },
      { label: 'x'.repeat(61) },
      { limitUsd: 0 },
      { limitUsd: 0.5 },
      { limitUsd: NaN },
      { limitUsd: 1001 },
      { expiresOn: '2030-02-30' },
      { expiresOn: 'soon' },
      { expiresOn: '2020-01-01' },
    ])
      await expect(createFriendLink({ ...good, ...bad }, 'admin')).rejects.toThrow(FriendLinkError);
    await expect(updateFriendLink('nope', good, 'admin')).rejects.toThrow('no longer exists');
    await expect(replaceFriendLink('nope', 'admin')).rejects.toThrow('no longer exists');
    expect(await listFriendLinks()).toEqual([]);
    expect(await context.sql`SELECT * FROM admin_audit_events`).toEqual([]);
  });

  it('records every change without recording a code', async () => {
    const { id, code } = await link();
    await updateFriendLink(id, { label: 'Mum', limitUsd: 9, expiresOn: '' }, 'admin');
    const next = await replaceFriendLink(id, 'admin');
    await turnOffFriendLink(id, 'admin');
    const events =
      await context.sql`SELECT * FROM admin_audit_events WHERE target_id=${id} ORDER BY created_at`;
    expect(events.map((e) => e.action)).toEqual([
      'create-link',
      'update-link',
      'replace-link',
      'turn-off-link',
    ]);
    expect(JSON.stringify(events)).not.toContain(code);
    expect(JSON.stringify(events)).not.toContain(next);
  });

  it('spends guesses before checking them, per network, and gives them back', async () => {
    const tries = await Promise.all(
      Array.from({ length: 20 }, () => takeGuess('password', 'home', 8)),
    );
    expect(tries.filter(Boolean)).toHaveLength(8);
    expect(await takeGuess('password', 'home', 8)).toBe(false);
    expect(await takeGuess('password', 'office', 8)).toBe(true);
    expect(await takeGuess('link', 'home', 8)).toBe(true);
    await forgiveGuesses('password', 'home');
    expect(await takeGuess('password', 'home', 8)).toBe(true);
    for (let i = 0; i < 8; i++) await takeGuess('password', 'home', 8);
    expect(await takeGuess('password', 'home', 8)).toBe(false);
    await context.sql`UPDATE site_request_limits SET window_start=now()-interval '11 minutes'`;
    expect(await takeGuess('password', 'home', 8)).toBe(true);
    const buckets = await context.sql`SELECT bucket FROM site_request_limits`;
    expect(JSON.stringify(buckets)).not.toContain('home');
  });

  it('limits open endpoints per network each minute', async () => {
    const calls = await Promise.allSettled(
      Array.from({ length: 25 }, () => limitRequests('plays', 'home')),
    );
    // A minute boundary during the test can only let more through, never fewer.
    expect(calls.filter((c) => c.status === 'fulfilled').length).toBeGreaterThanOrEqual(20);
    await expect(limitRequests('plays', 'office')).resolves.toBeUndefined();
  });
});
