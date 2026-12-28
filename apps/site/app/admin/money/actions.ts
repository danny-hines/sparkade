'use server';

import { revalidatePath } from 'next/cache';
import { requireAdminIdentity } from '@/lib/admin-auth';
import { adminAuditEvent } from '@/lib/admin-audit';
import { ensureArcadeSchema, env } from '@/lib/arcade';
import { getSql } from '@/lib/db';
import { done, problem, type AdminResult } from '../result';

export async function saveLimitsAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  await ensureArcadeSchema();
  const enabled = form.get('enabled') === 'on',
    estimate = Number(form.get('gameEstimate'));
  const game = Number(form.get('gameCap')),
    daily = Number(form.get('dailyCap')),
    total = Number(form.get('totalCap'));
  if (
    !(estimate >= 0.01 && estimate <= 100) ||
    [game, daily, total].some((n) => !Number.isFinite(n) || n < 0 || n > 10000) ||
    (enabled && Math.min(game, daily, total) <= 0)
  )
    return problem('Every limit has to be more than $0 while people can make games.');
  if (
    enabled &&
    (process.env.SPARKADE_GENERATION_BACKEND !== 'vercel' ||
      !(
        process.env.GENERATION_BLOB_READ_WRITE_TOKEN ||
        (process.env.SPARKADE_PROVIDER === 'mock' &&
          process.env.SPARKADE_LOCAL_GENERATION_STORAGE_DIR)
      ))
  )
    return problem(
      'The website isn’t set up to make games yet. It needs the generation backend and private Blob storage.',
    );
  const sql = getSql();
  await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext(${`arcade-spend:${env()}`}))`,
    sql`INSERT INTO arcade_settings(environment,enabled,game_estimate,game_cap,daily_cap,total_cap) VALUES(${env()},${enabled},${estimate},${game},${daily},${total})
      ON CONFLICT(environment) DO UPDATE SET enabled=EXCLUDED.enabled,game_estimate=EXCLUDED.game_estimate,game_cap=EXCLUDED.game_cap,daily_cap=EXCLUDED.daily_cap,total_cap=EXCLUDED.total_cap`,
    adminAuditEvent(sql, {
      actorUserId: admin.userId,
      action: 'creation-settings',
      targetType: 'environment',
      targetId: env(),
      details: { enabled, estimate, game, daily, total },
    }),
  ]);
  revalidatePath('/', 'layout');
  return done('Limits saved.');
}
