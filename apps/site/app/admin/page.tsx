import Link from 'next/link';
import { listAdminGames } from '@/lib/admin-games';
import { attentionList, kioskHealth, spendByMaker, stuckGames } from '@/lib/admin-overview';
import { settings } from '@/lib/arcade';
import { overallSpend } from '@/lib/creation-budget';
import { getSql } from '@/lib/db';
import { listFriendLinks } from '@/lib/friend-links';
import { listKioskMetaCredentials } from '@/lib/kiosk-meta-credentials';
import { metaSpendSummaries, SHARED_META_KEY } from '@/lib/kiosk-meta-spend';
import { countOtherKiosks, listManagedKiosks } from '@/lib/kiosks';
import { ago } from '@/lib/relative-time';
import { ActionButton } from './feedback';
import { LinkForm } from './friends/link-form';
import { GameGridAdmin } from './game-wall';
import { startStuckGamesAction } from './games/actions';
import { HiddenKiosksNotice, StatusDot } from './kiosks/parts';
import { PairForm } from './kiosks/pair-form';
import { TodaySpend } from './money/today';
import { getAdminPageIdentity } from './page-access';
import { SheetButton } from './sheet';

export const metadata = { title: 'Admin' };
export const dynamic = 'force-dynamic';

export default async function AdminHome() {
  const identity = await getAdminPageIdentity('/admin');
  if (!identity) return null;
  const config = await settings();
  const sql = getSql();
  const [games, kiosks, links, credentials, hidden, stuck, makers, [spent]] = await Promise.all([
    listAdminGames({ adminUserId: identity.userId }),
    listManagedKiosks(identity.userId),
    listFriendLinks(),
    listKioskMetaCredentials(identity.userId),
    countOtherKiosks(identity.userId),
    stuckGames(),
    spendByMaker(identity.userId),
    sql`SELECT * FROM ${overallSpend(sql)} spend`,
  ]);
  const keys = await metaSpendSummaries([SHARED_META_KEY, ...credentials.map((c) => c.id)]);
  const active = kiosks
    .filter((kiosk) => !kiosk.revokedAt)
    .sort((a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? ''));
  const weekAgo = Date.now() - 7 * 86_400_000;
  const attention = attentionList({
    kiosks,
    links,
    caps: config,
    spend: { today: Number(spent.today), total: Number(spent.total) },
    pausedKeys: Object.values(keys)
      .filter((key) => key.paused)
      .map((key) => credentials.find((c) => c.id === key.keyId)?.label ?? 'Sparkade’s own key'),
    failedBy: games
      .filter((game) => game.state === 'failed' && Date.parse(game.createdAt) > weekAgo)
      .map((game) => game.maker.name),
    review: games.filter((game) => game.state === 'review'),
  });
  return (
    <>
      <div className="adm-head adm-head-pair">
        <h1>Home</h1>
        <SheetButton label="Pair a kiosk" title="Pair a kiosk">
          <PairForm />
        </SheetButton>
        <SheetButton label="New friend link" title="New friend link" className="adm-btn main">
          <LinkForm />
        </SheetButton>
      </div>
      <HiddenKiosksNotice count={hidden} />
      <div className="adm-home">
        <div>
          <section className="adm-block" aria-labelledby="attention-title">
            <header>
              <h2 id="attention-title">Needs a look</h2>
            </header>
            {stuck > 0 && (
              <div className="adm-todo">
                <span>
                  <b>
                    {stuck} {stuck === 1 ? 'game hasn’t' : 'games haven’t'} started
                  </b>
                  <small>They start by themselves overnight, or you can start them now.</small>
                </span>
                <ActionButton action={startStuckGamesAction} fields={{}}>
                  Start now
                </ActionButton>
              </div>
            )}
            {attention.map((item) => (
              <div className="adm-todo" key={item.key}>
                <span>
                  <b>{item.title}</b>
                  <small>{item.detail}</small>
                </span>
                {item.href && (
                  <Link className="adm-btn" href={item.href}>
                    {item.action}
                  </Link>
                )}
              </div>
            ))}
            {!attention.length && !stuck && <p className="adm-sub">Nothing right now.</p>}
          </section>
          <section className="adm-block" aria-labelledby="newest-title">
            <header>
              <h2 id="newest-title">Newest games</h2>
              <Link href="/admin/games">All games</Link>
            </header>
            <GameGridAdmin
              className="adm-strip"
              games={games.filter((game) => game.state === 'ready').slice(0, 8)}
              empty="No games yet."
            />
          </section>
        </div>
        <div>
          <section className="adm-block" aria-labelledby="today-title">
            <header>
              <h2 id="today-title">Spent today</h2>
              <Link href="/admin/money">Money</Link>
            </header>
            <TodaySpend makers={makers} website={Number(spent.today)} dailyCap={config.dailyCap} />
          </section>
          <section className="adm-block" aria-labelledby="kiosks-title">
            <header>
              <h2 id="kiosks-title">Kiosks</h2>
              <Link href="/admin/kiosks">All</Link>
            </header>
            <ul className="adm-lines">
              {active.map((kiosk) => (
                <li key={kiosk.id}>
                  <Link href={`/admin/kiosks/${kiosk.id}`}>
                    <StatusDot health={kioskHealth(kiosk.lastSeenAt)} />
                    <span>{kiosk.name}</span>
                    <span className="adm-sub">{ago(kiosk.lastSeenAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {!active.length && <p className="adm-sub">None paired yet.</p>}
          </section>
        </div>
      </div>
    </>
  );
}
