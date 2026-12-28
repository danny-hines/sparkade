import Link from 'next/link';
import { notFound } from 'next/navigation';
import { listAdminGames } from '@/lib/admin-games';
import { listFriendLinks } from '@/lib/friend-links';
import { linkPath } from '@/lib/link-codes';
import { ago } from '@/lib/relative-time';
import { CopyButton } from '../../copy-button';
import { ActionButton, ConfirmButton } from '../../feedback';
import { GameGridAdmin } from '../../game-wall';
import { Bar } from '../../money/today';
import { getAdminPageIdentity } from '../../page-access';
import { addMoneyAction, replaceLinkAction, turnOffLinkAction } from '../actions';
import { LinkForm } from '../link-form';
import { LinkStatus } from '../parts';

export const metadata = { title: 'Admin · Friend' };
export const dynamic = 'force-dynamic';

export default async function FriendPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const identity = await getAdminPageIdentity(`/admin/friends/${id}`);
  if (!identity) return null;
  const link = (await listFriendLinks()).find((item) => item.id === id);
  if (!link) notFound();
  const games = await listAdminGames({ adminUserId: identity.userId, ownerId: link.userId });
  const off = link.status === 'off';
  return (
    <>
      <Link className="adm-back" href="/admin/friends">
        ‹ Friends
      </Link>
      <div className="adm-head">
        <h1>{link.label}</h1>
        <p>
          {link.openedAt ? `Opened ${ago(link.openedAt).toLowerCase()}` : 'Never opened'}
          {link.handle && (
            <>
              {' '}
              · <a href={`/u/${link.handle}`}>@{link.handle}</a>
            </>
          )}
        </p>
        {!off && link.code && link.status !== 'expired' && (
          <CopyButton
            path={linkPath(link.code)}
            className="adm-btn main"
            copied={`Link for ${link.label} copied.`}
          />
        )}
      </div>
      {!off && !link.code && (
        <p className="adm-alert">
          This link still works, but it can’t be shown again because the secret that locks it
          changed. Replace it to get one you can copy.
        </p>
      )}
      <div className="adm-two">
        <section aria-labelledby="games-title">
          <h2 id="games-title">
            {games.length} {games.length === 1 ? 'game' : 'games'}
          </h2>
          <GameGridAdmin
            className="adm-grid small"
            games={games}
            showMaker={false}
            empty="No games yet."
          />
        </section>
        <section aria-label="Limit and settings">
          <p>
            <span className="adm-big">${link.spentUsd.toFixed(2)}</span>{' '}
            <span className="adm-sub">of ${link.limitUsd.toFixed(2)}</span>
          </p>
          <Bar spent={link.spentUsd} limit={link.limitUsd} label="Spent" />
          <p>
            <LinkStatus link={link} />
            {link.gamesActive > 0 && `, ${link.gamesActive} being made`}
          </p>
          {!off && (
            <>
              <div className="adm-acts adm-gap">
                {['5', '10'].map((amount) => (
                  <ActionButton
                    key={amount}
                    action={addMoneyAction}
                    fields={{ id: link.id, amountUsd: amount }}
                  >
                    Add ${amount}
                  </ActionButton>
                ))}
              </div>
              <hr />
              {/* Starts over after any change, so saving never brings an old limit back. */}
              <LinkForm key={`${link.label}:${link.limitUsd}:${link.expiresOn}`} link={link} />
            </>
          )}
          <hr />
          <div className="adm-acts">
            <ConfirmButton
              action={replaceLinkAction}
              fields={{ id: link.id }}
              className="adm-btn"
              label={off ? 'Turn back on' : 'Replace link'}
              explain={
                off
                  ? 'This makes a new link to the same games and balance.'
                  : 'The old link stops working on every device. They keep their games and balance.'
              }
              yes={off ? 'Make a new link' : 'Replace it'}
            />
            {!off && (
              <ConfirmButton
                action={turnOffLinkAction}
                fields={{ id: link.id }}
                label="Turn off"
                explain="They can’t get to their games any more. Games being made still finish, and public ones stay up."
                yes="Turn it off"
              />
            )}
          </div>
        </section>
      </div>
    </>
  );
}
