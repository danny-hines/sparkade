import { ensureProfile, overallBudget, settings } from './arcade';
import { isFriend } from './creation-budget';
import { friendLinkFor } from './friend-links';

/**
 * Why this person cannot start a game right now, in words for them, or null if
 * they can. The SQL that admits a game makes the same checks when it is saved.
 */
export async function creationProblem(
  profile: Pick<Awaited<ReturnType<typeof ensureProfile>>, 'userId' | 'suspended'>,
  config: Awaited<ReturnType<typeof settings>>,
): Promise<string | null> {
  if (profile.suspended) return 'Your account is paused.';
  if (!config.enabled || config.gameCap <= 0 || config.dailyCap <= 0 || config.totalCap <= 0)
    return 'Making games is paused for now.';
  if (isFriend(profile.userId)) {
    const link = await friendLinkFor(profile.userId);
    if (!link || link.status === 'off')
      return 'Your link no longer works. Ask the person who sent it for a new one.';
    if (link.status === 'expired')
      return 'Your link has expired, so you can’t make new games. Your library stays here. Ask the person who sent it for more time.';
    if (link.status === 'used-up')
      return 'You’ve made all the games your link covers. Ask the person who sent it for more.';
  }
  const budget = await overallBudget();
  if (budget.left < config.gameEstimate)
    return budget.endsToday
      ? 'The arcade has made all the games it can today. Please try again tomorrow.'
      : 'The arcade has made all the games it can for now.';
  return null;
}
