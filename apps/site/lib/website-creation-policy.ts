/** Counts queued, generating and review-pending games for one person. */
export const MAX_ACTIVE_WEBSITE_GAMES = 3;
export interface ActiveWebsiteGame {
  id: string;
  title: string;
}
