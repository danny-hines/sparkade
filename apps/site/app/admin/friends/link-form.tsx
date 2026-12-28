import { DEFAULT_LINK_LIMIT_USD, MAX_LINK_LIMIT_USD, type FriendLink } from '@/lib/friend-links';
import { AdminForm } from '../feedback';
import { createLinkAction, saveLinkAction } from './actions';

export function LinkForm({ link }: { link?: FriendLink }) {
  return (
    <>
      {!link && (
        <p className="adm-sub">
          They can make games until the money runs out. Anyone who has the link can use it, and can
          see that person’s games and photos.
        </p>
      )}
      <AdminForm action={link ? saveLinkAction : createLinkAction}>
        {link && <input type="hidden" name="id" value={link.id} />}
        <label>
          {link ? 'Name' : 'Who it’s for'}
          <input
            className="adm-in"
            name="label"
            defaultValue={link?.label}
            placeholder="Mom"
            maxLength={60}
            autoComplete="off"
            required
            data-first-field
          />
          <small>Only you see this name.</small>
        </label>
        <label>
          Limit, in dollars
          <input
            className="adm-in"
            name="limitUsd"
            type="number"
            min={1}
            max={MAX_LINK_LIMIT_USD}
            step="0.01"
            defaultValue={link?.limitUsd ?? DEFAULT_LINK_LIMIT_USD}
            required
          />
          <small>The last game can go a little over. Games that fail don’t count.</small>
        </label>
        <label>
          Last day
          <input
            className="adm-in"
            name="expiresOn"
            type="date"
            defaultValue={link?.expiresOn ?? ''}
          />
          <small>Leave empty for no end.</small>
        </label>
        <button type="submit" className="adm-btn main">
          {link ? 'Save changes' : 'Make link'}
        </button>
      </AdminForm>
    </>
  );
}
