import Link from 'next/link';
import { listAdminGames } from '@/lib/admin-games';
import { listFriendLinks, type FriendLink } from '@/lib/friend-links';
import { linkPath, linkSecretConfigured } from '@/lib/link-codes';
import { ago } from '@/lib/relative-time';
import { CopyButton } from '../copy-button';
import { Bar } from '../money/today';
import { getAdminPageIdentity } from '../page-access';
import { SheetButton } from '../sheet';
import { Thumbs } from '../thumbs';
import { LinkForm } from './link-form';
import { LinkStatus, shortDay } from './parts';

export const metadata = { title: 'Admin · Friends' };
export const dynamic = 'force-dynamic';

export default async function FriendsPage() {
  const identity = await getAdminPageIdentity('/admin/friends');
  if (!identity) return null;
  const ready = linkSecretConfigured();
  const [links, games] = ready
    ? await Promise.all([listFriendLinks(), listAdminGames({ adminUserId: identity.userId })])
    : [[], []];
  const on = links.filter((link) => link.status !== 'off'),
    off = links.filter((link) => link.status === 'off');
  const row = (link: FriendLink & { code: string | null }) => (
    <li key={link.id} className="adm-row friend">
      <span className="k1">
        <Link className="adm-row-link" href={`/admin/friends/${link.id}`}>
          {link.label}
        </Link>
        <small>
          {link.openedAt ? `Opened ${ago(link.openedAt).toLowerCase()}` : 'Never opened'}
        </small>
      </span>
      <span className="k2">
        <Bar spent={link.spentUsd} limit={link.limitUsd} label={`Spent by ${link.label}`} />
        <small>
          ${link.spentUsd.toFixed(2)} of ${link.limitUsd.toFixed(2)}
        </small>
      </span>
      <span className="k3">
        <LinkStatus link={link} />
        {link.expiresOn && link.status !== 'expired' && (
          <small>Until {shortDay(link.expiresOn)}</small>
        )}
      </span>
      <Thumbs games={games.filter((game) => game.maker.id === link.id)} />
      <span className="k5">
        {link.code && link.status !== 'off' && link.status !== 'expired' && (
          <CopyButton
            path={linkPath(link.code)}
            label={`Copy link for ${link.label}`}
            copied={`Link for ${link.label} copied.`}
          />
        )}
      </span>
      <span className="adm-go" aria-hidden="true">
        ›
      </span>
    </li>
  );
  return (
    <>
      <div className="adm-head">
        <h1>Friends</h1>
        {ready && (
          <SheetButton label="New link" title="New friend link" className="adm-btn main">
            <LinkForm />
          </SheetButton>
        )}
      </div>
      {!ready && (
        <p className="adm-alert" role="alert">
          Friend links need SPARKADE_INVITE_CODE_SECRET, at least 32 random characters. Set it and
          redeploy.
        </p>
      )}
      {on.length ? (
        <ul className="adm-rows">{on.map(row)}</ul>
      ) : (
        ready && <p className="adm-sub">No links yet. Make one and send it to someone.</p>
      )}
      {off.length > 0 && (
        <details className="adm-more-list">
          <summary>
            {off.length} turned off {off.length === 1 ? 'link' : 'links'}
          </summary>
          <ul className="adm-rows">{off.map(row)}</ul>
        </details>
      )}
    </>
  );
}
