import Link from 'next/link';
import { listAdminGames, type AdminGame } from '@/lib/admin-games';
import { kioskHealth, newestKioskVersion, runsOlderVersion } from '@/lib/admin-overview';
import { countOtherKiosks, listManagedKiosks } from '@/lib/kiosks';
import { ago } from '@/lib/relative-time';
import { getAdminPageIdentity } from '../page-access';
import { SheetButton } from '../sheet';
import { Thumbs } from '../thumbs';
import { PairForm } from './pair-form';
import { HiddenKiosksNotice, StatusDot } from './parts';

export const metadata = { title: 'Admin · Kiosks' };
export const dynamic = 'force-dynamic';

export default async function KiosksPage() {
  const identity = await getAdminPageIdentity('/admin/kiosks');
  if (!identity) return null;
  const [kiosks, hidden, games] = await Promise.all([
    listManagedKiosks(identity.userId),
    countOtherKiosks(identity.userId),
    listAdminGames({ adminUserId: identity.userId }),
  ]);
  const active = kiosks
      .filter((kiosk) => !kiosk.revokedAt)
      .sort((a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? '')),
    disconnected = kiosks.filter((kiosk) => kiosk.revokedAt);
  const newest = newestKioskVersion(kiosks);
  const madeBy = (id: string): AdminGame[] => games.filter((game) => game.maker.id === id);
  return (
    <>
      <div className="adm-head">
        <h1>Kiosks</h1>
        <SheetButton label="Pair a kiosk" title="Pair a kiosk" className="adm-btn main">
          <PairForm />
        </SheetButton>
      </div>
      <HiddenKiosksNotice count={hidden} />
      {active.length ? (
        <>
          <div className="adm-row-labels kiosk" aria-hidden="true">
            <span />
            <span>Name</span>
            <span>Last seen</span>
            <span>Version</span>
            <span>Games</span>
          </div>
          <ul className="adm-rows">
            {active.map((kiosk) => {
              const health = kioskHealth(kiosk.lastSeenAt),
                older = runsOlderVersion(kiosk, newest);
              return (
                <li key={kiosk.id} className="adm-row kiosk">
                  <StatusDot health={health} />
                  <span className="k1">
                    <Link className="adm-row-link" href={`/admin/kiosks/${kiosk.id}`}>
                      {kiosk.name}
                    </Link>
                    <small>
                      {kiosk.runtime?.model ?? 'Doesn’t report its model'}
                      <span className={`adm-phone ${health === 'quiet' ? 'adm-warn' : ''}`}>
                        {' '}
                        · {ago(kiosk.lastSeenAt)}
                      </span>
                    </small>
                  </span>
                  <span className={health === 'quiet' ? 'adm-warn' : ''}>
                    {ago(kiosk.lastSeenAt)}
                  </span>
                  <span>
                    {kiosk.runtime ? (
                      <span className={older ? 'adm-warn' : ''}>
                        {kiosk.runtime.version}
                        {older ? ' · older' : ''}
                      </span>
                    ) : (
                      <span className="adm-sub">Doesn’t report</span>
                    )}
                  </span>
                  <span className="adm-num">
                    {kiosk.gameCount} {kiosk.gameCount === 1 ? 'game' : 'games'}
                  </span>
                  <Thumbs games={madeBy(kiosk.id)} />
                  <span className="adm-go" aria-hidden="true">
                    ›
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="adm-sub">
          No kiosks yet. Open Settings, then Registration on a kiosk to get a code.
        </p>
      )}
      {disconnected.length > 0 && (
        <details className="adm-more-list">
          <summary>
            {disconnected.length} disconnected {disconnected.length === 1 ? 'kiosk' : 'kiosks'}
          </summary>
          <ul className="adm-lines">
            {disconnected.map((kiosk) => (
              <li key={kiosk.id}>
                <Link href={`/admin/kiosks/${kiosk.id}`}>
                  <StatusDot health="off" />
                  <span>{kiosk.name}</span>
                  <span className="adm-sub">Disconnected {ago(kiosk.revokedAt).toLowerCase()}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
