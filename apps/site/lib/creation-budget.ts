import type { Sql } from './db';
import { siteEnvironment } from './environment';

// Who may start a game, and what a game counts against. Real provider costs come
// from arcade_spend, which every website request is recorded in. The checks here
// apply only when a game starts; lib/website-spend.ts enforces the overall caps
// on each request while it is made.

type Fragment = ReturnType<Sql>;

const FRIEND_PREFIX = 'link:';

/** Someone who came in through a friend link owns their games under this ID. */
export const friendUserId = (linkId: string) => `${FRIEND_PREFIX}${linkId}`;
export const isFriend = (userId: string) => userId.startsWith(FRIEND_PREFIX);
export const friendLinkId = (userId: string) =>
  isFriend(userId) ? userId.slice(FRIEND_PREFIX.length) : null;

/**
 * SQL for the dollars one person's games count against their link. A game being
 * made counts as at least a typical game, so several started together cannot all
 * use the same last dollar. A failed or canceled attempt counts nothing.
 */
export function countedSpend(sql: Sql, userId: Fragment): Fragment {
  return sql`(SELECT COALESCE(sum(CASE g.settlement
      WHEN 'released' THEN 0
      WHEN 'held' THEN GREATEST(c.cost,COALESCE(t.game_estimate,1))
      ELSE c.cost END),0)
    FROM arcade_generations g LEFT JOIN arcade_settings t ON t.environment=g.environment
    CROSS JOIN LATERAL (SELECT GREATEST(COALESCE(sum(COALESCE(x.charged,x.reserved)),0)-g.uncounted_usd,0) AS cost
      FROM arcade_spend x WHERE x.job_id=g.job_id) c
    WHERE g.environment=${siteEnvironment()} AND g.user_id=${userId})`;
}

/** How many more typical games fit. The last one may run a little over the limit. */
export function gamesLeft(limitUsd: number, spentUsd: number, estimateUsd: number): number {
  return Math.max(0, Math.floor((limitUsd - spentUsd) / estimateUsd + 0.5));
}

/** SQL for whether this person's link lets them start a game. Keep in step with `gamesLeft`. */
export function linkAllowsGame(sql: Sql, userId: string): Fragment {
  // The admin has no link and no limit of their own. A friend ID with no usable link is refused.
  const linkId = friendLinkId(userId);
  if (linkId === null) return sql`TRUE`;
  return sql`EXISTS(SELECT 1 FROM friend_links l JOIN arcade_settings b ON b.environment=l.environment
    WHERE l.environment=${siteEnvironment()} AND l.id=${linkId}
      AND l.off_at IS NULL AND (l.expires_at IS NULL OR l.expires_at>now())
      AND l.limit_usd-${countedSpend(sql, sql`${userId}`)}>=b.game_estimate/2)`;
}

/** SQL for what every website game has cost today (UTC, like the daily cap) and in all. */
export function overallSpend(sql: Sql): Fragment {
  return sql`(SELECT COALESCE(sum(COALESCE(charged,reserved)),0) AS total,
    COALESCE(sum(COALESCE(charged,reserved)) FILTER(
      WHERE created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0) AS today
    FROM arcade_spend WHERE environment=${siteEnvironment()})`;
}
