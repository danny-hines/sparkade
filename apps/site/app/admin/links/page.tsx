import {
  DEFAULT_LINK_LIMIT_USD,
  listFriendLinks,
  MAX_LINK_LIMIT_USD,
  type FriendLink,
} from '@/lib/friend-links';
import { linkPath, linkSecretConfigured } from '@/lib/link-codes';
import { SubmitButton } from '../../components/game-controls';
import { AdminNotice, type AdminQuery } from '../admin-notice';
import { getAdminPageIdentity } from '../page-access';
import { changeLinkAction, createLinkAction } from './actions';
import { CopyLinkButton } from './copy-link-button';

export const metadata = { title: 'Admin · Friend links' };
export const dynamic = 'force-dynamic';

const STATUS = {
  active: 'Working',
  'used-up': 'Limit reached',
  expired: 'Expired',
  off: 'Turned off',
} as const;

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

function day(value: string) {
  return new Date(value).toLocaleDateString('en-US', {
    timeZone: value.length === 10 ? 'UTC' : 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function LinkFields({ link }: { link?: FriendLink }) {
  return (
    <>
      <label>
        Who it’s for
        <input
          name="label"
          defaultValue={link?.label}
          placeholder="Mom"
          maxLength={60}
          autoComplete="off"
          required
        />
      </label>
      <label>
        Limit (USD)
        <input
          name="limitUsd"
          type="number"
          min={1}
          max={MAX_LINK_LIMIT_USD}
          step="0.01"
          defaultValue={link?.limitUsd ?? DEFAULT_LINK_LIMIT_USD}
          required
        />
      </label>
      <label>
        Last day (optional)
        <input name="expiresOn" type="date" defaultValue={link?.expiresOn ?? ''} />
      </label>
    </>
  );
}

function LinkCard({ link }: { link: FriendLink & { code: string | null } }) {
  const off = link.status === 'off';
  return (
    <article
      id={`link-${link.id}`}
      className={`admin-kiosk-card admin-link-card ${off ? 'revoked' : ''}`}
      aria-labelledby={`label-${link.id}`}
    >
      <div className="admin-card-topline">
        <span className={`admin-status-dot ${link.status === 'active' ? '' : 'revoked'}`} />
        <span>{STATUS[link.status]}</span>
        <strong>{link.openedAt ? `Last opened ${day(link.openedAt)}` : 'Not opened yet'}</strong>
      </div>
      <h3 id={`label-${link.id}`}>{link.label}</h3>
      <p className="admin-link-spend">
        <strong>${link.spentUsd.toFixed(2)}</strong> of ${link.limitUsd.toFixed(2)} used
      </p>
      <progress
        value={Math.min(link.spentUsd, link.limitUsd)}
        max={link.limitUsd}
        aria-label={`Spending for ${link.label}`}
      />
      <p className="admin-muted">
        {count(link.gamesMade, 'game')} made
        {link.gamesActive ? `, ${link.gamesActive} in progress` : ''} · about{' '}
        {count(link.gamesLeft, 'game')} left
        {link.expiresOn
          ? ` · ${link.status === 'expired' ? 'ended' : 'works through'} ${day(link.expiresOn)}`
          : ''}
        {link.handle && (
          <>
            {' '}
            · <a href={`/u/${link.handle}`}>@{link.handle}</a>
          </>
        )}
      </p>
      {!off &&
        (link.code ? (
          <CopyLinkButton path={linkPath(link.code)} label={link.label} />
        ) : (
          <p className="admin-muted">
            This link still works, but it can’t be shown again because the encryption secret
            changed. Replace it to get one you can copy.
          </p>
        ))}
      {!off && (
        <details className="admin-link-edit">
          <summary>Edit or add money</summary>
          <form action={changeLinkAction}>
            <input type="hidden" name="id" value={link.id} />
            <input type="hidden" name="action" value="save" />
            <LinkFields link={link} />
            <SubmitButton className="">Save</SubmitButton>
          </form>
        </details>
      )}
      <details className="admin-danger-zone">
        <summary>{off ? 'Turn back on' : 'Replace or turn off'}</summary>
        <p>
          {off
            ? 'This makes a new link to the same games and balance.'
            : 'Replace it if it was passed around: they keep their games and balance, and the old link stops working on every device.'}
        </p>
        <form action={changeLinkAction}>
          <input type="hidden" name="id" value={link.id} />
          <input type="hidden" name="action" value="replace" />
          <SubmitButton className="">{off ? 'Make a new link' : 'Replace link'}</SubmitButton>
        </form>
        {!off && (
          <>
            <p>
              Turning it off locks them out of their library. Games being made still finish, and
              published games stay up.
            </p>
            <form action={changeLinkAction}>
              <input type="hidden" name="id" value={link.id} />
              <input type="hidden" name="action" value="turn-off" />
              <SubmitButton className="">Turn off</SubmitButton>
            </form>
          </>
        )}
      </details>
    </article>
  );
}

export default async function FriendLinksPage({
  searchParams,
}: {
  searchParams: Promise<AdminQuery>;
}) {
  if (!(await getAdminPageIdentity('/admin/links'))) return null;
  const secretReady = linkSecretConfigured();
  const links = secretReady ? await listFriendLinks() : [];
  return (
    <>
      <section className="admin-hero">
        <span className="admin-kicker">Friends and family</span>
        <h1>Friend links</h1>
        <p>
          Give someone their own link and they can make games, up to the limit you set. Anyone who
          has a link can use its balance and see that person’s games and photos.
        </p>
      </section>
      <AdminNotice query={await searchParams} />
      {!secretReady && (
        <p className="admin-notice error" role="alert">
          Friend links need SPARKADE_INVITE_CODE_SECRET, at least 32 random characters. Set it and
          redeploy.
        </p>
      )}
      <section className="admin-section" aria-labelledby="new-link-title">
        <div className="admin-section-heading">
          <h2 id="new-link-title">New link</h2>
          <p>
            The limit is checked when a game starts, so the last game can go a little over. Games
            that fail don’t count.
          </p>
        </div>
        <form className="admin-pair-form admin-link-form" action={createLinkAction}>
          <LinkFields />
          <SubmitButton className="" disabled={!secretReady}>
            Create link
          </SubmitButton>
        </form>
      </section>
      <section className="admin-section" aria-labelledby="links-title">
        <div className="admin-section-heading">
          <h2 id="links-title">Links</h2>
          <p>To see what they see, open a link in a private window.</p>
        </div>
        {links.length ? (
          <div className="admin-kiosk-grid">
            {links.map((link) => (
              <LinkCard key={link.id} link={link} />
            ))}
          </div>
        ) : (
          <p className="admin-empty">No links yet. Create the first one above.</p>
        )}
      </section>
    </>
  );
}
