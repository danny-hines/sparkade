import { AdminForm } from '../feedback';
import { pairKioskAction } from './actions';

export function PairForm() {
  return (
    <>
      <p className="adm-sub">On the kiosk, open Settings, then Registration. It shows a code.</p>
      <AdminForm action={pairKioskAction}>
        <label>
          Code
          <input
            className="adm-in"
            name="code"
            placeholder="K7M4-PQ9D"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={9}
            required
            data-first-field
          />
        </label>
        <label>
          Name
          <input
            className="adm-in"
            name="name"
            placeholder="Living room cabinet"
            maxLength={80}
            autoComplete="off"
            required
          />
          <small>Shown on the site next to games made here.</small>
        </label>
        <label className="adm-switch">
          <input type="checkbox" role="switch" name="listed" />
          <span>Put new games in the public arcade</span>
        </label>
        <button type="submit" className="adm-btn main">
          Pair kiosk
        </button>
      </AdminForm>
    </>
  );
}
