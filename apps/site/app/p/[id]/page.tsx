import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { browseGames, ensureArcadeSchema, env } from '@/lib/arcade';
import { getSql } from '@/lib/db';
import { buildPublicGameMetadata } from '@/lib/public-game-sharing';
import { getPublicGame } from '@/lib/public-games';
import { GameTiles } from '../../components/game-tiles';
import { SiteFrame, viewer } from '../../components/site-frame';
import { GameStatus } from './game-status';

type PublicGamePageProps = {
  params: Promise<{ id: string }>;
};

const findGame = cache(getPublicGame);

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PublicGamePageProps): Promise<Metadata> {
  const { id } = await params;
  const game = await findGame(id);
  if (!game) return { title: 'Game not found' };
  return buildPublicGameMetadata(game);
}

export default async function PublicGamePage({ params }: PublicGamePageProps) {
  const { id } = await params;
  const game = await findGame(id);
  if (!game) notFound();
  await ensureArcadeSchema();
  const user = await viewer();
  const [[stats], more] = await Promise.all([
    getSql()`SELECT
      (SELECT handle FROM arcade_profiles WHERE environment=${env()} AND user_id=${game.ownerId ?? ''}) AS handle,
      EXISTS(SELECT 1 FROM arcade_favorites WHERE environment=${env()} AND user_id=${user?.userId ?? ''} AND game_id=${game.id}) AS saved`,
    browseGames({ limit: 9 }),
  ]);
  const others = more.games.filter((other) => other.id !== game.id).slice(0, 8);

  return (
    <SiteFrame>
      <GameStatus
        initialGame={game}
        viewer={{
          handle: stats.handle ?? null,
          signedIn: Boolean(user),
          saved: Boolean(stats.saved),
        }}
      />
      {others.length > 0 && (
        <section className="game-more">
          <h2>More to play</h2>
          <GameTiles games={others} />
        </section>
      )}
    </SiteFrame>
  );
}
