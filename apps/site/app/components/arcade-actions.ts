'use server';
import { start } from 'workflow/api';
import { generateGameWorkflow } from '@/workflows/generate-game';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { ArcadeError, ActiveGameError, manageGame, setFavorite } from '@/lib/arcade';
import {
  createWebsiteGame,
  cancelWebsiteGame,
  retryWebsiteGame,
  resumeAdminWebsiteGame,
  resumeWebsiteGame,
} from '@/lib/website-generation';
import { requireAdminIdentity } from '@/lib/admin-auth';
import type { ActiveWebsiteGame } from '@/lib/website-creation-policy';
import { getSiteMember } from '@/lib/site-access';

export async function favoriteAction(_previous: { error: string }, form: FormData) {
  const member = await getSiteMember();
  if (!member) redirect('/join?next=/play');
  try {
    await setFavorite(member.userId, String(form.get('id')), form.get('wanted') === 'true');
    revalidatePath('/', 'layout');
    return { error: '' };
  } catch (error) {
    return {
      error:
        error instanceof ArcadeError
          ? error.message
          : 'Could not save that game. Please try again.',
    };
  }
}
export async function manageGameAction(form: FormData) {
  const member = await getSiteMember();
  if (!member) redirect('/join?next=/me');
  let message = 'Game updated.';
  try {
    await manageGame(member.userId, String(form.get('id')), String(form.get('action')));
  } catch (error) {
    message = error instanceof ArcadeError ? error.message : 'Could not update your game.';
  }
  revalidatePath('/', 'layout');
  redirect(`/me?notice=${encodeURIComponent(message)}`);
}
export interface CreateGameState {
  error: string;
  activeGames?: ActiveWebsiteGame[];
}
export async function createGameAction(
  _previous: CreateGameState,
  form: FormData,
): Promise<CreateGameState> {
  const member = await getSiteMember();
  if (!member) redirect('/join?next=/create');
  let id: string;
  let notice = '';
  try {
    id = await createWebsiteGame(
      member.userId,
      String(form.get('prompt') ?? ''),
      String(form.get('archetype')),
      String(form.get('key')),
      String(form.get('heroName') ?? ''),
      form.get('photo'),
    );
    try {
      const row = await resumeWebsiteGame(member.userId, id);
      if (row) await start(generateGameWorkflow, [row.id, row.attempt]);
    } catch {
      notice = 'Your game is saved. Use Start generation if it does not begin shortly.';
    }
  } catch (error) {
    return {
      ...(error instanceof ActiveGameError ? { activeGames: error.games } : {}),
      error:
        error instanceof ArcadeError
          ? error.message
          : 'Could not submit your game. Please try again.',
    };
  }
  revalidatePath('/', 'layout');
  redirect(`/me/games/${id}${notice ? `?notice=${encodeURIComponent(notice)}` : ''}`);
}
export async function cancelGameAction(form: FormData) {
  const member = await getSiteMember();
  if (!member) redirect('/join?next=/me');
  await cancelWebsiteGame(member.userId, String(form.get('jobId')));
  revalidatePath('/', 'layout');
  redirect('/me');
}

export async function retryGameAction(form: FormData) {
  const member = await getSiteMember();
  if (!member) redirect('/join?next=/me');
  let notice = 'Retry queued.';
  let gameId: string | null = null;
  try {
    const row = await retryWebsiteGame(member.userId, String(form.get('jobId')));
    gameId = row.public_id;
    try {
      await start(generateGameWorkflow, [row.id, row.attempt]);
    } catch {
      notice = 'Your retry is saved. Use Start generation if it does not begin shortly.';
    }
  } catch (error) {
    notice =
      error instanceof ArcadeError ? error.message : 'Could not retry your game. Please try again.';
  }
  revalidatePath('/', 'layout');
  redirect(
    `${gameId ? `/me/games/${encodeURIComponent(gameId)}` : '/me'}?notice=${encodeURIComponent(notice)}`,
  );
}

export async function startAdminGameAction(form: FormData) {
  const admin = await requireAdminIdentity();
  const id = String(form.get('id'));
  let notice = 'Generation queued.';
  try {
    const row = await resumeAdminWebsiteGame(admin, id);
    if (row) await start(generateGameWorkflow, [row.id, row.attempt]);
    else notice = 'This game has already started or is no longer eligible to start.';
  } catch (error) {
    notice =
      error instanceof ArcadeError
        ? error.message
        : 'Generation could not start. Please try again.';
  }
  revalidatePath('/', 'layout');
  redirect(`/me/games/${encodeURIComponent(id)}?notice=${encodeURIComponent(notice)}`);
}

export async function startGameAction(form: FormData) {
  const member = await getSiteMember();
  if (!member) redirect('/join?next=/me');
  const id = String(form.get('id'));
  let notice = 'Generation queued.';
  try {
    const row = await resumeWebsiteGame(member.userId, id);
    if (row) await start(generateGameWorkflow, [row.id, row.attempt]);
    else notice = 'This game has already started or is no longer eligible to start.';
  } catch (error) {
    notice =
      error instanceof ArcadeError
        ? error.message
        : 'Generation could not start. Please try again.';
  }
  revalidatePath('/', 'layout');
  redirect(`/me/games/${encodeURIComponent(id)}?notice=${encodeURIComponent(notice)}`);
}
