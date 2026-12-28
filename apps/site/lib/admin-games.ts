import { GENERATED_GAME_ASSET_FILES } from '@sparkade/shared';
import { ensureArcadeSchema } from './arcade-schema';
import { friendLinkId } from './creation-budget';
import { getSql } from './db';
import { siteEnvironment } from './environment';
import { ensureGenerationSchema, scope } from './generation/store';
import { ensurePublicGamesSchema, safePublicAssetUrl } from './public-games';
import { websiteFailure } from './website-failure';

/** Enough for every game made so far, and still quick to send and search in the browser. */
export const ADMIN_GAME_LIMIT = 1000;

export type AdminGameState = 'ready' | 'making' | 'failed' | 'review' | 'removed';

export interface AdminGameMaker {
  kind: 'kiosk' | 'friend' | 'you' | 'other';
  /** Kiosk ID or link ID, for filtering and for linking to its page. */
  id: string;
  name: string;
}

export interface AdminGame {
  id: string;
  title: string;
  type: string | null;
  maker: AdminGameMaker;
  state: AdminGameState;
  listed: boolean;
  cover: string | null;
  createdAt: string;
}

type GameRow = Record<string, unknown>;

export function adminGameState(row: {
  status: unknown;
  moderation: unknown;
  job_status?: unknown;
  waiting?: unknown;
}): AdminGameState {
  if (row.moderation === 'rejected') return row.job_status === 'done' ? 'removed' : 'failed';
  if (row.job_status === 'review' || row.waiting) return 'review';
  if (row.status === 'ready') return 'ready';
  return row.status === 'failed' ? 'failed' : 'making';
}

function maker(row: GameRow): AdminGameMaker {
  const owner = row.owner_id ? String(row.owner_id) : null;
  if (!owner)
    return {
      kind: 'kiosk',
      id: String(row.kiosk_id ?? ''),
      name: String(row.current_kiosk_name ?? row.kiosk_name),
    };
  const link = friendLinkId(owner);
  if (link) return { kind: 'friend', id: link, name: String(row.link_label ?? 'A friend') };
  // Anyone else signed in before friend links existed, or is the admin.
  return row.is_admin
    ? { kind: 'you', id: 'you', name: 'You' }
    : { kind: 'other', id: 'other', name: 'An earlier account' };
}

export async function listAdminGames(options: {
  adminUserId: string;
  kioskId?: string;
  ownerId?: string;
  limit?: number;
}): Promise<AdminGame[]> {
  await ensureArcadeSchema();
  await ensurePublicGamesSchema();
  const art = GENERATED_GAME_ASSET_FILES.keyArt;
  const rows =
    await getSql()`SELECT p.id,p.title,p.status,p.moderation,p.feed_visibility,p.owner_id,
      p.owner_id=${options.adminUserId} AS is_admin,p.kiosk_id,p.kiosk_name,p.created_at,
      COALESCE(p.spec_json->>'archetype',g.archetype) AS archetype,p.assets_json->>${art} AS art,
      j.status AS job_status,l.label AS link_label,
      g.review_policy='legacy' AND g.input_review='pending' AND j.status='queued' AS waiting,k.name AS current_kiosk_name
    FROM public_games p LEFT JOIN arcade_generations g ON g.game_id=p.id
    LEFT JOIN generation_jobs j ON j.id=g.job_id
    LEFT JOIN friend_links l ON l.environment=p.environment AND p.owner_id='link:'||l.id
    LEFT JOIN kiosks k ON k.id=p.kiosk_id
    WHERE p.deleted_at IS NULL AND (p.owner_id IS NULL OR p.environment=${siteEnvironment()})
      AND (${options.kioskId ?? null}::text IS NULL OR p.kiosk_id=${options.kioskId ?? null})
      AND (${options.ownerId ?? null}::text IS NULL OR p.owner_id=${options.ownerId ?? null})
    ORDER BY p.created_at DESC,p.id DESC LIMIT ${options.limit ?? ADMIN_GAME_LIMIT}`;
  return rows.map((row) => {
    const state = adminGameState(row as { status: unknown; moderation: unknown });
    return {
      id: String(row.id),
      title: String(row.title ?? '').trim() || 'Untitled game',
      type: row.archetype ? String(row.archetype) : null,
      maker: maker(row),
      state,
      listed: row.feed_visibility === 'listed',
      cover:
        state !== 'ready'
          ? null
          : row.owner_id
            ? `/api/games/${row.id}/assets/${art}`
            : safePublicAssetUrl(row.art ? String(row.art) : null),
      createdAt: new Date(row.created_at as string | Date).toISOString(),
    };
  });
}

export interface AdminGameDetails {
  tagline: string | null;
  /** What a friend asked for. Kiosk visitors' ideas are not shown here. */
  idea: string | null;
  heroName: string | null;
  hasPhoto: boolean;
  problem: string | null;
  /** Dollars paid to make it, or null when it was not made on the server. */
  costUsd: number | null;
  /** Some requests never reported a price, so the real cost is higher. */
  costIncomplete: boolean;
  jobId: string | null;
}

/** Read when one game is opened: a finished job is far too big to load for a whole list. */
export async function adminGameDetails(id: string): Promise<AdminGameDetails | null> {
  await ensureArcadeSchema();
  await ensureGenerationSchema();
  const [row] = await getSql()`SELECT p.owner_id,p.status,p.moderation,p.message,
      p.spec_json->'meta'->>'tagline' AS tagline,g.job_id,g.prompt,g.input_review,
      j.status AS job_status,j.state->'job'->'creationBrief'->>'heroName' AS hero_name,
      COALESCE(NULLIF(j.state->'job'->'error','null'::jsonb),j.state->'game'->'failure') AS error,
      j.state->'job'->>'hasPhoto'='true' AND j.checkpoint<>'' AND NOT j.cleanup_pending
        AND j.status NOT IN ('done','canceled') AND g.input_review<>'rejected' AS has_photo,
      web.cost AS web_cost,made.cost AS made_cost,made.unpriced
    FROM public_games p LEFT JOIN arcade_generations g ON g.game_id=p.id
    LEFT JOIN generation_jobs j ON j.id=g.job_id
    LEFT JOIN LATERAL (SELECT sum(COALESCE(charged,reserved)) AS cost
      FROM arcade_spend WHERE job_id=g.job_id) web ON TRUE
    LEFT JOIN LATERAL (SELECT sum((u.event->>'costUsd')::numeric) AS cost,
        count(*) FILTER(WHERE u.event->>'costUsd' IS NULL) AS unpriced
      FROM generation_jobs m JOIN generation_usage u ON u.job_id=m.id
      WHERE m.public_id=p.id AND m.scope=${scope()}) made ON TRUE
    WHERE p.id=${id} AND p.deleted_at IS NULL
      AND (p.owner_id IS NULL OR p.environment=${siteEnvironment()})`;
  if (!row) return null;
  const cost = row.owner_id ? row.web_cost : row.made_cost;
  const failed = adminGameState(row as { status: unknown; moderation: unknown }) === 'failed';
  return {
    tagline: row.tagline ? String(row.tagline) : null,
    idea: row.prompt ? String(row.prompt) : null,
    heroName: row.hero_name ? String(row.hero_name) : null,
    hasPhoto: Boolean(row.has_photo),
    problem: !failed
      ? null
      : row.owner_id
        ? websiteFailure({
            status: String(row.job_status),
            moderation: String(row.moderation),
            inputReview: row.input_review ? String(row.input_review) : null,
            error: row.error,
          })
        : String(row.message || 'This game couldn’t be finished.'),
    costUsd: cost == null ? null : Number(cost),
    costIncomplete: !row.owner_id && Number(row.unpriced ?? 0) > 0,
    jobId: row.job_id ? String(row.job_id) : null,
  };
}
