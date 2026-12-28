import type { KioskMetaCredentialSummary } from '@/lib/kiosk-meta-credentials';
import {
  META_BILLING_TIME_ZONE,
  SHARED_META_KEY,
  type MetaSpendSummary,
} from '@/lib/kiosk-meta-spend';
import { AdminForm, ConfirmButton } from '../feedback';
import { SheetButton } from '../sheet';
import { disableMetaKeyAction, saveMetaKeyAction, setMetaLimitsAction } from './key-actions';

const usd = (value: number) => `$${value.toFixed(2)}`;
const when = (value: string) =>
  new Date(value).toLocaleString('en-US', {
    timeZone: META_BILLING_TIME_ZONE,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
  });

export function MetaKeys({
  credentials,
  configured,
  spending,
}: {
  credentials: KioskMetaCredentialSummary[];
  configured: boolean;
  spending: Record<string, MetaSpendSummary>;
}) {
  const on = credentials.filter((credential) => !credential.revoked),
    off = credentials.filter((credential) => credential.revoked);
  return (
    <section className="adm-block" aria-labelledby="keys">
      <header>
        <h2 id="keys">Meta keys</h2>
        {configured && (
          <SheetButton label="Add a key" title="Add a Meta key">
            <p className="adm-sub">
              For a kiosk whose games someone else pays for. It’s locked away on the server and
              never shown again.
            </p>
            <KeyForm />
          </SheetButton>
        )}
      </header>
      {!configured && (
        <p className="adm-sub">
          To save keys here, set SPARKADE_KIOSK_META_SECRET in the deployment settings.
        </p>
      )}
      <ul className="adm-lines keys">
        <KeyLine
          name="Sparkade’s own key"
          used="The website, and every kiosk without a key of its own"
          summary={spending[SHARED_META_KEY]!}
        />
        {on.map((credential) => (
          <KeyLine
            key={credential.id}
            name={credential.label}
            suffix={credential.suffix}
            used={`${credential.assignedKiosks} ${credential.assignedKiosks === 1 ? 'kiosk' : 'kiosks'}`}
            summary={spending[credential.id]!}
            credentialId={credential.id}
            configured={configured}
          />
        ))}
      </ul>
      {off.length > 0 && (
        <details className="adm-more-list">
          <summary>
            {off.length} turned off {off.length === 1 ? 'key' : 'keys'}
          </summary>
          <ul className="adm-lines keys">
            {off.map((credential) => (
              <li key={credential.id}>
                <span>
                  {credential.label} <span className="adm-sub">••••{credential.suffix}</span>
                </span>
                <span className="adm-sub">
                  {usd(spending[credential.id]!.periods.lifetime.spent)} in all
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function KeyForm({ credentialId = '', label }: { credentialId?: string; label?: string }) {
  return (
    <AdminForm action={saveMetaKeyAction}>
      <input type="hidden" name="credentialId" value={credentialId} />
      <label>
        Name
        <input
          className="adm-in"
          name="label"
          defaultValue={label}
          placeholder="MPK team key"
          maxLength={80}
          autoComplete="off"
          required
        />
      </label>
      <label>
        {credentialId ? 'New Meta API key' : 'Meta API key'}
        <input
          className="adm-in"
          type="password"
          name="apiKey"
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          minLength={20}
          maxLength={4096}
          required
        />
        {credentialId && <small>Kiosks using this key switch on their next request.</small>}
      </label>
      <button type="submit" className="adm-btn main">
        {credentialId ? 'Replace key' : 'Save key'}
      </button>
    </AdminForm>
  );
}

function KeyLine({
  name,
  suffix,
  used,
  summary,
  credentialId,
  configured,
}: {
  name: string;
  suffix?: string;
  used: string;
  summary: MetaSpendSummary;
  credentialId?: string;
  configured?: boolean;
}) {
  const { daily, weekly, monthly, lifetime } = summary.periods,
    { dailyUsd, weeklyUsd, concurrency } = summary.limits;
  return (
    <li>
      <span>
        <b>{name}</b> {suffix && <span className="adm-sub">••••{suffix}</span>}
        <small>{used}</small>
        {summary.paused && (
          <small className="adm-warn">
            Paused: Meta charged more than expected. Save its limits to carry on.
          </small>
        )}
      </span>
      <span className="adm-num">
        {usd(monthly.spent)} <span className="adm-sub">this month</span>
        {(dailyUsd !== null || weeklyUsd !== null) && (
          <small>
            {[
              dailyUsd !== null && `${usd(daily.spent)} of ${usd(dailyUsd)} today`,
              weeklyUsd !== null && `${usd(weekly.spent)} of ${usd(weeklyUsd)} this week`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        )}
      </span>
      <SheetButton label="Manage" title={name}>
        <dl className="adm-facts">
          {(
            [
              ['Today', daily],
              ['This week', weekly],
              ['This month', monthly],
              ['In all', lifetime],
            ] as const
          ).map(([label, period]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {usd(period.spent)}
                {period.reserved > 0 && (
                  <span className="adm-sub"> + {usd(period.reserved)} held</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className="adm-sub">
          Meta requests only, estimated. The day starts again {when(summary.nextDailyReset)} Pacific
          and the week {when(summary.nextWeeklyReset)}. “Held” is set aside for requests whose price
          isn’t known yet.
        </p>
        <AdminForm action={setMetaLimitsAction}>
          <input type="hidden" name="keyId" value={summary.keyId} />
          {(
            [
              ['dailyUsd', 'Most in a day, in dollars', dailyUsd],
              ['weeklyUsd', 'Most in a week, in dollars', weeklyUsd],
            ] as const
          ).map(([field, label, value]) => (
            <label key={field}>
              {label}
              <input
                className="adm-in"
                type="number"
                name={field}
                min="0"
                max="1000000000"
                step="0.01"
                placeholder="No limit"
                defaultValue={value ?? ''}
              />
            </label>
          ))}
          <label>
            Requests at once
            <input
              className="adm-in"
              type="number"
              name="concurrency"
              min="1"
              max="10000"
              step="1"
              placeholder="No limit of its own"
              defaultValue={concurrency ?? ''}
            />
            <small>{summary.activeRequests} running now. $0 in a limit stops the key.</small>
          </label>
          <button type="submit" className="adm-btn main">
            {summary.paused ? 'Save limits and carry on' : 'Save limits'}
          </button>
        </AdminForm>
        {credentialId && (
          <>
            <hr />
            {configured && (
              <>
                <h3>Replace this key</h3>
                <KeyForm credentialId={credentialId} label={name} />
                <hr />
              </>
            )}
            <ConfirmButton
              action={disableMetaKeyAction}
              fields={{ credentialId }}
              label="Turn off this key"
              explain="The saved key is erased. Kiosks using it can’t make games until you choose another key on their page."
              yes="Turn it off"
            />
          </>
        )}
      </SheetButton>
    </li>
  );
}
