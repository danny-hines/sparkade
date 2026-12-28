import { randomUUID } from 'node:crypto';
import { adminAuditEvent } from './admin-audit';
import { ensureArcadeSchema } from './arcade-schema';
import { countedSpend, friendLinkId, friendUserId, gamesLeft } from './creation-budget';
import { getSql } from './db';
import { siteEnvironment as env } from './environment';
import {
  decryptLinkCode,
  encryptLinkCode,
  generateLinkCode,
  linkCodeDigest,
  parseLinkCode,
} from './link-codes';

export const DEFAULT_LINK_LIMIT_USD = 5;
export const MAX_LINK_LIMIT_USD = 1000;
const MAX_LABEL_LENGTH = 60;
/** An expiry date means the end of that day here. */
const TIME_ZONE = 'America/Los_Angeles';

export class FriendLinkError extends Error {}

export type FriendLinkStatus = 'active' | 'used-up' | 'expired' | 'off';

export interface FriendLink {
  id: string;
  userId: string;
  /** Private to the admin. */
  label: string;
  status: FriendLinkStatus;
  limitUsd: number;
  spentUsd: number;
  gamesLeft: number;
  gamesMade: number;
  gamesActive: number;
  handle: string | null;
  /** YYYY-MM-DD, the last day it can start games. Null never expires. */
  expiresOn: string | null;
  createdAt: string;
  openedAt: string | null;
}

const iso = (value: unknown) => (value ? new Date(value as string | Date).toISOString() : null);

async function readLinks(id: string | null) {
  await ensureArcadeSchema();
  const sql = getSql();
  const rows = await sql`SELECT l.*,l.expires_at<=now() AS expired,
      to_char((l.expires_at-interval '1 second') AT TIME ZONE ${TIME_ZONE},'YYYY-MM-DD') AS expires_on,
      COALESCE(s.game_estimate,1) AS estimate,p.handle,
      ${countedSpend(sql, sql`'link:'||l.id`)} AS spent,
      (SELECT count(*) FROM arcade_generations g WHERE g.environment=l.environment
        AND g.user_id='link:'||l.id AND g.settlement='captured') AS made,
      (SELECT count(*) FROM arcade_generations g WHERE g.environment=l.environment
        AND g.user_id='link:'||l.id AND g.settlement='held') AS active
    FROM friend_links l LEFT JOIN arcade_settings s ON s.environment=l.environment
    LEFT JOIN arcade_profiles p ON p.environment=l.environment AND p.user_id='link:'||l.id
    WHERE l.environment=${env()} AND (${id}::text IS NULL OR l.id=${id})
    ORDER BY (l.off_at IS NULL) DESC,l.created_at DESC,l.id`;
  return rows.map((row) => {
    const limitUsd = Number(row.limit_usd),
      spentUsd = Number(row.spent),
      left = gamesLeft(limitUsd, spentUsd, Number(row.estimate));
    const link: FriendLink = {
      id: String(row.id),
      userId: friendUserId(String(row.id)),
      label: String(row.label),
      status: row.off_at ? 'off' : row.expired ? 'expired' : left ? 'active' : 'used-up',
      limitUsd,
      spentUsd,
      gamesLeft: left,
      gamesMade: Number(row.made),
      gamesActive: Number(row.active),
      handle: row.handle ? String(row.handle) : null,
      expiresOn: row.expires_on ? String(row.expires_on) : null,
      createdAt: iso(row.created_at)!,
      openedAt: iso(row.opened_at),
    };
    return { link, cipher: String(row.code_cipher) };
  });
}

/** For the admin page only: includes each code, or null if it can no longer be read. */
export async function listFriendLinks(): Promise<Array<FriendLink & { code: string | null }>> {
  return (await readLinks(null)).map(({ link, cipher }) => ({
    ...link,
    code: decryptLinkCode(cipher),
  }));
}

export async function getFriendLink(id: string): Promise<FriendLink | null> {
  return (await readLinks(id))[0]?.link ?? null;
}

export async function friendLinkFor(userId: string): Promise<FriendLink | null> {
  const id = friendLinkId(userId);
  return id ? getFriendLink(id) : null;
}

/** The link a code opens, unless it has been turned off or replaced. */
export async function findFriendLink(
  input: unknown,
): Promise<{ id: string; label: string } | null> {
  const code = parseLinkCode(input);
  if (!code) return null;
  await ensureArcadeSchema();
  const [row] = await getSql()`SELECT id,label FROM friend_links
    WHERE environment=${env()} AND code_digest=${linkCodeDigest(code)} AND off_at IS NULL`;
  return row ? { id: String(row.id), label: String(row.label) } : null;
}

export async function markFriendLinkOpened(id: string) {
  await getSql()`UPDATE friend_links SET opened_at=now() WHERE environment=${env()} AND id=${id}`;
}

export interface FriendLinkInput {
  label: string;
  limitUsd: number;
  /** YYYY-MM-DD, or empty for no expiry. */
  expiresOn: string;
}

export function validateFriendLink(input: FriendLinkInput) {
  const label = input.label.trim().replace(/\s+/g, ' ');
  if (!label || label.length > MAX_LABEL_LENGTH)
    throw new FriendLinkError(`Say who the link is for, in up to ${MAX_LABEL_LENGTH} characters.`);
  const limitUsd = Math.round(input.limitUsd * 100) / 100;
  if (!Number.isFinite(limitUsd) || limitUsd < 1 || limitUsd > MAX_LINK_LIMIT_USD)
    throw new FriendLinkError(`Set a limit from $1 to $${MAX_LINK_LIMIT_USD}.`);
  const expiresOn = input.expiresOn.trim() || null;
  if (expiresOn) {
    const date = /^20\d\d-\d\d-\d\d$/.test(expiresOn) ? new Date(`${expiresOn}T00:00:00Z`) : null;
    // Dates that do not exist, such as February 30, roll over instead of failing.
    if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== expiresOn)
      throw new FriendLinkError('Choose a real expiry date, or leave it blank.');
  }
  return { label, limitUsd, expiresOn };
}

export async function createFriendLink(input: FriendLinkInput, actorUserId: string) {
  const { label, limitUsd, expiresOn } = validateFriendLink(input);
  const code = generateLinkCode(),
    cipher = encryptLinkCode(code),
    id = randomUUID();
  await ensureArcadeSchema();
  const sql = getSql();
  const [today] = await sql`SELECT to_char(now() AT TIME ZONE ${TIME_ZONE},'YYYY-MM-DD') AS day`;
  if (expiresOn && expiresOn < String(today.day))
    throw new FriendLinkError('That expiry date has already passed.');
  await sql.transaction([
    sql`INSERT INTO friend_links(id,environment,label,code_digest,code_cipher,limit_usd,expires_at)
      VALUES(${id},${env()},${label},${linkCodeDigest(code)},${cipher},${limitUsd},
        (${expiresOn}::date+1)::timestamp AT TIME ZONE ${TIME_ZONE})`,
    adminAuditEvent(sql, {
      actorUserId,
      action: 'create-link',
      targetType: 'friend-link',
      targetId: id,
      details: { label, limitUsd, expiresOn },
    }),
  ]);
  return { id, code };
}

/** Runs one change to a link and records it, or changes nothing when there is no such link. */
async function change(
  id: string,
  update: (sql: ReturnType<typeof getSql>) => ReturnType<ReturnType<typeof getSql>>,
  audit: { actorUserId: string; action: string; details?: Record<string, unknown> },
) {
  await ensureArcadeSchema();
  if (!(await getFriendLink(id))) throw new FriendLinkError('That link no longer exists.');
  const sql = getSql();
  await sql.transaction([
    update(sql),
    adminAuditEvent(sql, { ...audit, targetType: 'friend-link', targetId: id }),
  ]);
}

export async function updateFriendLink(id: string, input: FriendLinkInput, actorUserId: string) {
  const { label, limitUsd, expiresOn } = validateFriendLink(input);
  await change(
    id,
    (sql) => sql`UPDATE friend_links SET label=${label},limit_usd=${limitUsd},
      expires_at=(${expiresOn}::date+1)::timestamp AT TIME ZONE ${TIME_ZONE}
      WHERE environment=${env()} AND id=${id}`,
    { actorUserId, action: 'update-link', details: { label, limitUsd, expiresOn } },
  );
}

/** Raises the limit, so it cannot undo another change to the link. Returns the new limit. */
export async function addToFriendLink(id: string, amountUsd: number, actorUserId: string) {
  const amount = Math.round(amountUsd * 100) / 100;
  if (!Number.isFinite(amount) || amount < 1 || amount > MAX_LINK_LIMIT_USD)
    throw new FriendLinkError(`Add from $1 to $${MAX_LINK_LIMIT_USD}.`);
  await change(
    id,
    (sql) => sql`UPDATE friend_links SET limit_usd=LEAST(limit_usd+${amount},${MAX_LINK_LIMIT_USD})
      WHERE environment=${env()} AND id=${id}`,
    { actorUserId, action: 'add-to-link', details: { amount } },
  );
  return (await getFriendLink(id))!.limitUsd;
}

/** A new link to the same library and balance. The old one stops working, on every device. */
export async function replaceFriendLink(id: string, actorUserId: string) {
  const code = generateLinkCode(),
    cipher = encryptLinkCode(code);
  await change(
    id,
    (sql) => sql`UPDATE friend_links SET code_digest=${linkCodeDigest(code)},code_cipher=${cipher},
      off_at=NULL,opened_at=NULL WHERE environment=${env()} AND id=${id}`,
    { actorUserId, action: 'replace-link' },
  );
  return code;
}

/** Signs out every device. Games already being made still finish, and published ones stay up. */
export async function turnOffFriendLink(id: string, actorUserId: string) {
  await change(
    id,
    (sql) => sql`UPDATE friend_links SET off_at=now()
      WHERE environment=${env()} AND id=${id} AND off_at IS NULL`,
    { actorUserId, action: 'turn-off-link' },
  );
}
