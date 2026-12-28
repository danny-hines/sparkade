import { randomUUID } from 'node:crypto';
import { getSql, type Sql } from './db';
import { siteEnvironment } from './environment';

export async function ensureAdminAuditSchema(sql: Sql = getSql()) {
  await sql`CREATE TABLE IF NOT EXISTS admin_audit_events (
    id TEXT PRIMARY KEY,
    environment TEXT NOT NULL,
    actor_user_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`CREATE INDEX IF NOT EXISTS admin_audit_target
    ON admin_audit_events (environment, target_type, target_id)`;
}

/** One audit row, as a query so it can commit in the same transaction as its change. */
export function adminAuditEvent(
  sql: Sql,
  event: {
    actorUserId: string;
    action: string;
    targetType: string;
    targetId: string;
    details?: Record<string, unknown>;
  },
) {
  return sql`INSERT INTO admin_audit_events(id,environment,actor_user_id,action,target_type,target_id,details_json)
    VALUES(${randomUUID()},${siteEnvironment()},${event.actorUserId},${event.action},
      ${event.targetType},${event.targetId},${JSON.stringify(event.details ?? {})}::jsonb)`;
}
