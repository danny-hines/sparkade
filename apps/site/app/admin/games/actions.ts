'use server';

import { revalidatePath } from 'next/cache';
import { start } from 'workflow/api';
import { requireAdminIdentity } from '@/lib/admin-auth';
import { adminGameDetails, ADMIN_GAME_LIMIT, type AdminGameDetails } from '@/lib/admin-games';
import { ArcadeError, ensureArcadeSchema, env } from '@/lib/arcade';
import { getSql } from '@/lib/db';
import { isFeedVisibility } from '@/lib/kiosks';
import { setPublicGameFeedVisibility } from '@/lib/public-games';
import { reviewWebsiteGame } from '@/lib/website-generation';
import { generateGameWorkflow } from '@/workflows/generate-game';
import { done, problem, shortId, text, type AdminResult } from '../result';

export async function gameDetailsAction(id: string): Promise<AdminGameDetails | null> {
  await requireAdminIdentity();
  return typeof id === 'string' && id.length <= 80 ? adminGameDetails(id) : null;
}

export async function setGamesVisibilityAction(form: FormData): Promise<AdminResult> {
  await requireAdminIdentity();
  const ids = [...new Set(form.getAll('gameId').map(String))].slice(0, ADMIN_GAME_LIMIT),
    visibility = text(form, 'visibility');
  if (!ids.length || !isFeedVisibility(visibility)) return problem('Choose at least one game.');
  const changed = await setPublicGameFeedVisibility(ids, visibility);
  revalidatePath('/admin', 'layout');
  revalidatePath('/play');
  if (!changed) return problem('Could not change that game. Friends decide for their own.');
  const where = visibility === 'listed' ? 'in the public arcade' : 'link only',
    left = ids.length - changed;
  return done(
    ids.length === 1
      ? `Now ${where}.`
      : `${changed} ${changed === 1 ? 'game is' : 'games are'} now ${where}.${
          left ? ` ${left} left alone, because friends decide for their own.` : ''
        }`,
  );
}

async function decide(
  form: FormData,
  decision: 'approve-input' | 'approve-output' | 'reject' | 'takedown',
  success: string,
  href?: string,
): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  let message = success;
  try {
    const row = await reviewWebsiteGame(
      admin.userId,
      shortId(form, 'jobId'),
      decision,
      text(form, 'version'),
      text(form, 'reason'),
    );
    if (row) {
      try {
        await start(generateGameWorkflow, [row.id, row.attempt]);
      } catch {
        message = 'Approved, but it hasn’t started yet. You can start it from Home.';
      }
    }
  } catch (error) {
    return problem(error instanceof ArcadeError ? error.message : 'Could not save that.');
  }
  revalidatePath('/', 'layout');
  return done(message, href);
}

export async function takeDownGameAction(form: FormData): Promise<AdminResult> {
  return decide(form, 'takedown', 'Taken down.');
}

/** Only for games started before they were checked automatically. */
export async function reviewGameAction(form: FormData): Promise<AdminResult> {
  const decision = text(form, 'decision');
  if (decision !== 'approve-input' && decision !== 'approve-output' && decision !== 'reject') {
    await requireAdminIdentity();
    return problem('Choose whether to approve it.');
  }
  return decide(form, decision, decision === 'reject' ? 'Turned down.' : 'Approved.', '/admin');
}

export async function startStuckGamesAction(): Promise<AdminResult> {
  await requireAdminIdentity();
  await ensureArcadeSchema();
  const rows =
    await getSql()`SELECT j.id,j.attempt FROM generation_jobs j JOIN arcade_generations g ON g.job_id=j.id
    WHERE g.environment=${env()} AND (g.input_review='approved' OR (g.input_review='pending' AND g.review_policy='pg13-v1')) AND g.settlement='held' AND j.status='queued' AND j.run_id IS NULL LIMIT 100`;
  for (const row of rows) await start(generateGameWorkflow, [row.id, row.attempt]);
  revalidatePath('/admin', 'layout');
  return done(rows.length ? 'Started.' : 'Nothing was waiting.');
}
