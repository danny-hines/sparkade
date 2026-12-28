import { ensureArcadeSchema } from './arcade-schema';
import { friendLinkId } from './creation-budget';
import { getSql } from './db';
import { siteEnvironment } from './environment';
import type { FriendLink } from './friend-links';
import { ensureGenerationSchema, scope } from './generation/store';
import type { ManagedKiosk } from './kiosks';
import { ensureKioskBillingSchema } from './kiosk-billing-store';

const DAY_MS = 86_400_000;
/** A kiosk that is on checks in far more often than this. */
export const QUIET_DAYS = 7;

export type KioskHealth = 'seen' | 'aging' | 'quiet';

export function kioskHealth(lastSeenAt: string | null, now = Date.now()): KioskHealth {
  const days = lastSeenAt ? (now - Date.parse(lastSeenAt)) / DAY_MS : Infinity;
  return days >= QUIET_DAYS ? 'quiet' : days >= 1 ? 'aging' : 'seen';
}

/**
 * The newest version any of these kiosks is running. The site is not told what has been released,
 * so this is the only honest thing to compare the others with.
 */
export function newestKioskVersion(kiosks: ManagedKiosk[]) {
  return kiosks
    .filter((kiosk) => !kiosk.revokedAt)
    .flatMap((kiosk) => kiosk.runtime ?? [])
    .reduce<ManagedKiosk['runtime']>(
      (best, runtime) => (!best || runtime.versionCode > best.versionCode ? runtime : best),
      null,
    );
}

export function runsOlderVersion(kiosk: ManagedKiosk, newest: ManagedKiosk['runtime']) {
  return Boolean(
    !kiosk.revokedAt && kiosk.runtime && newest && kiosk.runtime.versionCode < newest.versionCode,
  );
}

export interface Attention {
  key: string;
  title: string;
  detail: string;
  href?: string;
  action: string;
}

const names = (list: string[]) =>
  list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** What Home asks the admin to look at, most pressing first. Nothing here changes anything. */
export function attentionList(input: {
  kiosks: ManagedKiosk[];
  links: FriendLink[];
  spend: { today: number; total: number };
  caps: { enabled: boolean; dailyCap: number; totalCap: number };
  pausedKeys: string[];
  failedBy: string[];
  review: Array<{ id: string; title: string }>;
  now?: number;
}): Attention[] {
  const now = input.now ?? Date.now(),
    list: Attention[] = [];
  if (input.caps.enabled && input.spend.total >= input.caps.totalCap * 0.8)
    list.push({
      key: 'total-cap',
      title:
        input.spend.total >= input.caps.totalCap
          ? 'The website has used all its money'
          : 'The website has used most of its money',
      detail: `$${input.spend.total.toFixed(2)} of $${input.caps.totalCap}. When it runs out, nobody can make games on the website.`,
      href: '/admin/money',
      action: 'Change it',
    });
  if (input.caps.enabled && input.spend.today >= input.caps.dailyCap * 0.8)
    list.push({
      key: 'daily-cap',
      title:
        input.spend.today >= input.caps.dailyCap
          ? 'The website has reached today’s limit'
          : 'The website is close to today’s limit',
      detail: `$${input.spend.today.toFixed(2)} of $${input.caps.dailyCap} spent today.`,
      href: '/admin/money',
      action: 'Change it',
    });
  if (input.pausedKeys.length)
    list.push({
      key: 'paused-key',
      title: `${names(input.pausedKeys)} is paused`,
      detail:
        'Meta charged more than expected. Games using this key wait until you save its limits.',
      href: '/admin/money#keys',
      action: 'Look at it',
    });
  for (const game of input.review)
    list.push({
      key: `review-${game.id}`,
      title: `“${game.title}” is waiting for you to approve it`,
      detail: 'It was started before games were checked automatically.',
      href: `/admin/games/${game.id}`,
      action: 'Review',
    });
  for (const kiosk of input.kiosks) {
    if (kiosk.revokedAt || kioskHealth(kiosk.lastSeenAt, now) !== 'quiet') continue;
    const days = kiosk.lastSeenAt && Math.floor((now - Date.parse(kiosk.lastSeenAt)) / DAY_MS);
    list.push({
      key: `quiet-${kiosk.id}`,
      title: days
        ? `${kiosk.name} has been quiet for ${days} days`
        : `${kiosk.name} has never checked in`,
      detail: 'It may be switched off or have lost its Wi-Fi.',
      href: `/admin/kiosks/${kiosk.id}`,
      action: 'Open',
    });
  }
  const newest = newestKioskVersion(input.kiosks),
    older = input.kiosks.filter((kiosk) => runsOlderVersion(kiosk, newest));
  if (newest && older.length)
    list.push({
      key: 'older',
      title: `${count(older.length, 'kiosk')} ${older.length === 1 ? 'is' : 'are'} on an older version`,
      detail:
        newest.channel === 'pilot' && older.every((kiosk) => kiosk.runtime?.channel === 'stable')
          ? `Your newest has ${newest.version} through pilot updates. ${older.length === 1 ? 'This one gets' : 'These get'} stable updates.`
          : `Your newest is on ${newest.version}. ${names(older.map((kiosk) => kiosk.name))}.`,
      href: '/admin/kiosks',
      action: 'See which',
    });
  const empty = input.links.filter((link) => link.status === 'used-up');
  for (const link of empty)
    list.push({
      key: `link-${link.id}`,
      title: `${link.label} is out of games`,
      detail: `$${link.spentUsd.toFixed(2)} of $${link.limitUsd.toFixed(2)} used.`,
      href: `/admin/friends/${link.id}`,
      action: 'Add money',
    });
  if (input.failedBy.length)
    list.push({
      key: 'failed',
      title: `${count(input.failedBy.length, 'game')} didn’t finish this week`,
      detail: names([...new Set(input.failedBy)]),
      href: '/admin/games?show=failed',
      action: input.failedBy.length === 1 ? 'Show it' : 'Show them',
    });
  return list;
}

/** Approved games that never started, usually because the site was updating. */
export async function stuckGames(): Promise<number> {
  await ensureArcadeSchema();
  const [row] = await getSql()`SELECT count(*)::int AS stuck
    FROM generation_jobs j JOIN arcade_generations g ON g.job_id=j.id
    WHERE g.environment=${siteEnvironment()} AND g.settlement='held' AND j.status='queued'
      AND j.run_id IS NULL AND j.updated_at<now()-interval '2 minutes'
      AND (g.input_review='approved' OR (g.input_review='pending' AND g.review_policy='pg13-v1'))`;
  return Number(row.stuck);
}

export interface MakerSpend {
  key: string;
  name: string;
  href: string | null;
  kind: 'kiosk' | 'website';
  today: number;
  month: number;
}

/**
 * Dollars by who made the games. Website requests are all in arcade_spend, whoever was paid.
 * A kiosk's are in its jobs' usage; talking to a kiosk has no job, so that is only in the Meta
 * ledger. A day starts at midnight UTC, like the website's daily limit.
 */
export async function spendByMaker(adminUserId: string): Promise<MakerSpend[]> {
  await Promise.all([ensureArcadeSchema(), ensureGenerationSchema(), ensureKioskBillingSchema()]);
  const sql = getSql();
  const day = sql`date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    month = sql`now()-interval '30 days'`;
  const [website, kiosks] = await Promise.all([
    sql`SELECT g.user_id,max(l.label) AS label,
        COALESCE(sum(COALESCE(s.charged,s.reserved)) FILTER(WHERE s.created_at>=${day}),0) AS today,
        COALESCE(sum(COALESCE(s.charged,s.reserved)),0) AS month
      FROM arcade_spend s JOIN arcade_generations g ON g.job_id=s.job_id
      LEFT JOIN friend_links l ON l.environment=g.environment AND g.user_id='link:'||l.id
      WHERE s.environment=${siteEnvironment()} AND s.created_at>=${month} GROUP BY g.user_id`,
    sql`WITH paid AS (
        SELECT j.owner,(u.event->>'costUsd')::numeric AS cost,(u.event->>'at')::timestamptz AS at
        FROM generation_jobs j JOIN generation_usage u ON u.job_id=j.id
        WHERE j.scope=${scope()} AND j.owner LIKE 'kiosk:%' AND j.updated_at>=${month}
        UNION ALL SELECT owner,COALESCE(charged,reserved),created_at FROM kiosk_meta_spend
        WHERE scope=${scope()} AND job_id IS NULL AND owner LIKE 'kiosk:%' AND created_at>=${month})
      SELECT k.id,k.name,COALESCE(sum(paid.cost) FILTER(WHERE paid.at>=${day}),0) AS today,
        COALESCE(sum(paid.cost),0) AS month
      FROM paid JOIN kiosks k ON paid.owner='kiosk:'||k.id
      WHERE paid.at>=${month} AND k.owner_user_id=${adminUserId} GROUP BY k.id,k.name`,
  ]);
  return [
    ...website.map((row): MakerSpend => {
      const link = friendLinkId(String(row.user_id));
      return {
        key: String(row.user_id),
        name: row.label
          ? String(row.label)
          : link
            ? 'A friend'
            : row.user_id === adminUserId
              ? 'You'
              : 'An earlier account',
        href: link && row.label ? `/admin/friends/${link}` : null,
        kind: 'website',
        today: Number(row.today),
        month: Number(row.month),
      };
    }),
    ...kiosks.map((row): MakerSpend => ({
      key: `kiosk:${row.id}`,
      name: String(row.name),
      href: `/admin/kiosks/${row.id}`,
      kind: 'kiosk',
      today: Number(row.today),
      month: Number(row.month),
    })),
  ].sort((a, b) => b.today - a.today || b.month - a.month);
}
