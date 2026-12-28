'use client';

import { useState } from 'react';
import {
  DEFAULT_KIOSK_DISPLAY_COPY,
  KIOSK_TAGLINE_MAX_LENGTH,
  KIOSK_TITLE_MAX_LENGTH,
} from '@sparkade/shared';
import type { KioskMetaCredentialSummary } from '@/lib/kiosk-meta-credentials';
import type { ManagedKiosk } from '@/lib/kiosks';
import { AdminForm } from '../../feedback';
import { saveKioskAction } from '../actions';

/** The default words are shown as hints, so an untouched field stays empty. */
const own = (value: string, standard: string) => (value === standard ? '' : value);

export function KioskSettings({
  kiosk,
  credentials,
  credentialId,
}: {
  kiosk: Pick<ManagedKiosk, 'id' | 'name' | 'defaultFeedVisibility' | 'displayCopy'>;
  credentials: KioskMetaCredentialSummary[];
  credentialId: string;
}) {
  const standard = DEFAULT_KIOSK_DISPLAY_COPY;
  const [title, setTitle] = useState(own(kiosk.displayCopy.title, standard.title)),
    [tagline, setTagline] = useState(own(kiosk.displayCopy.tagline, standard.tagline));
  const current = credentials.find((credential) => credential.id === credentialId);
  // A key that is gone still blocks the kiosk, so it has to be shown.
  const blocked = Boolean(credentialId) && (!current || current.revoked);
  return (
    <>
      <div className="adm-screen" aria-hidden="true">
        <strong>{title.trim() || standard.title}</strong>
        <span>{tagline.trim() || standard.tagline}</span>
      </div>
      <AdminForm action={saveKioskAction}>
        <input type="hidden" name="kioskId" value={kiosk.id} />
        <label>
          Title
          <input
            className="adm-in"
            name="title"
            value={title}
            placeholder={standard.title}
            maxLength={KIOSK_TITLE_MAX_LENGTH}
            autoComplete="off"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label>
          Tagline
          <input
            className="adm-in"
            name="tagline"
            value={tagline}
            placeholder={standard.tagline}
            maxLength={KIOSK_TAGLINE_MAX_LENGTH}
            autoComplete="off"
            onChange={(event) => setTagline(event.target.value)}
          />
        </label>
        <hr />
        <label>
          Kiosk name
          <input
            className="adm-in"
            name="name"
            defaultValue={kiosk.name}
            maxLength={80}
            autoComplete="off"
            required
          />
          <small>Shown on the site next to games made here.</small>
        </label>
        <label className="adm-switch">
          <input
            type="checkbox"
            role="switch"
            name="listed"
            defaultChecked={kiosk.defaultFeedVisibility === 'listed'}
          />
          <span>
            Put new games in the public arcade
            <small>Games already made stay as they are.</small>
          </span>
        </label>
        <label>
          Meta key it uses
          <select className="adm-in" name="credentialId" defaultValue={credentialId}>
            <option value="">Sparkade’s own key</option>
            {credentials
              .filter((credential) => !credential.revoked || credential.id === credentialId)
              .map((credential) => (
                <option key={credential.id} value={credential.id}>
                  {credential.label} ••••{credential.suffix}
                  {credential.revoked ? ' (turned off)' : ''}
                </option>
              ))}
            {credentialId && !current && <option value={credentialId}>A missing key</option>}
          </select>
          {blocked && (
            <small className="adm-warn">
              This key is turned off, so the kiosk can’t make games. Choose another.
            </small>
          )}
        </label>
        <button type="submit" className="adm-btn main">
          Save changes
        </button>
      </AdminForm>
    </>
  );
}
