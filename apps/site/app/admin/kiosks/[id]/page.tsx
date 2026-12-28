import Link from 'next/link';
import { notFound } from 'next/navigation';
import { listAdminGames } from '@/lib/admin-games';
import { kioskHealth, newestKioskVersion, runsOlderVersion } from '@/lib/admin-overview';
import { listKioskMetaAssignments, listKioskMetaCredentials } from '@/lib/kiosk-meta-credentials';
import { listManagedKiosks } from '@/lib/kiosks';
import { ago } from '@/lib/relative-time';
import { ConfirmButton } from '../../feedback';
import { GameGridAdmin } from '../../game-wall';
import { getAdminPageIdentity } from '../../page-access';
import { disconnectKioskAction } from '../actions';
import { StatusDot } from '../parts';
import { KioskSettings } from './settings-form';

export const metadata = { title: 'Admin · Kiosk' };
export const dynamic = 'force-dynamic';

const UPDATE: Record<string, string> = {
  downloading: 'Downloading an update',
  ready: 'Update ready to install',
  installing: 'Installing an update',
  failed: 'Its last update failed',
};

export default async function KioskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const identity = await getAdminPageIdentity(`/admin/kiosks/${id}`);
  if (!identity) return null;
  const [kiosks, games, credentials, assignments] = await Promise.all([
    listManagedKiosks(identity.userId),
    listAdminGames({ adminUserId: identity.userId, kioskId: id }),
    listKioskMetaCredentials(identity.userId),
    listKioskMetaAssignments(identity.userId),
  ]);
  const kiosk = kiosks.find((item) => item.id === id);
  if (!kiosk) notFound();
  const off = Boolean(kiosk.revokedAt),
    { runtime } = kiosk,
    older = runsOlderVersion(kiosk, newestKioskVersion(kiosks));
  return (
    <>
      <Link className="adm-back" href="/admin/kiosks">
        ‹ Kiosks
      </Link>
      <div className="adm-head">
        <StatusDot health={off ? 'off' : kioskHealth(kiosk.lastSeenAt)} />
        <h1>{kiosk.name}</h1>
        <p>
          {off
            ? `Disconnected ${ago(kiosk.revokedAt).toLowerCase()}`
            : kiosk.lastSeenAt
              ? `Seen ${ago(kiosk.lastSeenAt).toLowerCase()}`
              : 'Never checked in'}
          {runtime && (
            <>
              {' '}
              · {runtime.model} · {runtime.version}
              {older && <span className="adm-warn"> (older version)</span>}
              {runtime.channel === 'pilot' && ' · pilot updates'}
              {UPDATE[runtime.updateState] && ` · ${UPDATE[runtime.updateState]}`}
            </>
          )}
        </p>
      </div>
      <div className="adm-two">
        <section aria-labelledby="games-title">
          <h2 id="games-title">
            {kiosk.gameCount} {kiosk.gameCount === 1 ? 'game' : 'games'} made here
          </h2>
          <GameGridAdmin
            className="adm-grid small"
            games={games}
            showMaker={false}
            empty="No games yet."
          />
        </section>
        <section aria-labelledby="settings-title">
          <h2 id="settings-title">{off ? 'Disconnected' : 'What its screen says'}</h2>
          {off ? (
            <p className="adm-sub">
              This kiosk can’t make or share games. Its games stay where they are. To use it again,
              pair it again.
            </p>
          ) : (
            <>
              <KioskSettings
                key={kiosk.updatedAt}
                kiosk={kiosk}
                credentials={credentials}
                credentialId={assignments[kiosk.id] ?? ''}
              />
              <hr />
              <ConfirmButton
                action={disconnectKioskAction}
                fields={{ kioskId: kiosk.id }}
                label="Disconnect this kiosk"
                explain="It stops making and sharing games until you pair it again. Its games stay where they are."
                yes="Disconnect"
              />
            </>
          )}
        </section>
      </div>
    </>
  );
}
