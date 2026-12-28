import type { Metadata } from 'next';
import Link from 'next/link';
import { ARCHETYPE_IDS } from '@sparkade/shared';
import { browseGames } from '@/lib/arcade';
import { ArcadeEmpty, gameTypeLabel } from '../components/arcade-ui';
import { GameTiles } from '../components/game-tiles';
import { SiteFrame } from '../components/site-frame';
import { PlayFilters } from './filters';
import { playHref } from './play-href';

export const metadata: Metadata = { title: 'Play', alternates: { canonical: '/play' } };
export const dynamic = 'force-dynamic';

export default async function PlayPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 120) : '',
    type = ARCHETYPE_IDS.find((id) => id === params.type) ?? '',
    sort = params.sort === 'plays' || params.sort === 'likes' ? params.sort : 'recent';
  const page = Math.max(1, Math.min(1000, Math.floor(Number(params.page)) || 1));
  const { games, more } = await browseGames({ q, type, sort, page, limit: 24 });
  return (
    <SiteFrame active="play">
      <PlayFilters
        q={q}
        type={type}
        sort={sort}
        types={ARCHETYPE_IDS.map((id) => ({ id, label: gameTypeLabel(id) }))}
      />
      {games.length ? (
        <GameTiles games={games} />
      ) : (
        <ArcadeEmpty
          title="Nothing matches"
          description="Try fewer words, or another type of game."
          action={
            <Link className="arc-button" href="/play">
              Show every game
            </Link>
          }
        />
      )}
      {(page > 1 || more) && (
        <nav className="arc-pagination" aria-label="Game pages">
          {page > 1 && (
            <Link
              className="arc-button-secondary"
              href={playHref({ q, type, sort, page: page - 1 })}
            >
              ← Previous
            </Link>
          )}
          {more && (
            <Link
              className="arc-button-secondary"
              href={playHref({ q, type, sort, page: page + 1 })}
            >
              Next →
            </Link>
          )}
        </nav>
      )}
    </SiteFrame>
  );
}
