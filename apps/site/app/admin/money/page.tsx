import Link from 'next/link';
import { spendByMaker } from '@/lib/admin-overview';
import { settings } from '@/lib/arcade';
import { overallSpend } from '@/lib/creation-budget';
import { getSql } from '@/lib/db';
import { listKioskMetaCredentials } from '@/lib/kiosk-meta-credentials';
import { kioskMetaEncryptionConfigured } from '@/lib/kiosk-meta-secret';
import { metaSpendSummaries, SHARED_META_KEY } from '@/lib/kiosk-meta-spend';
import { AdminForm } from '../feedback';
import { getAdminPageIdentity } from '../page-access';
import { saveLimitsAction } from './actions';
import { MetaKeys } from './keys';
import { Bar, TodaySpend } from './today';

export const metadata = { title: 'Admin · Money' };
export const dynamic = 'force-dynamic';

export default async function MoneyPage() {
  const identity = await getAdminPageIdentity('/admin/money');
  if (!identity) return null;
  const config = await settings(),
    sql = getSql();
  const [makers, credentials, [spent]] = await Promise.all([
    spendByMaker(identity.userId),
    listKioskMetaCredentials(identity.userId),
    sql`SELECT * FROM ${overallSpend(sql)} spend`,
  ]);
  const spending = await metaSpendSummaries([SHARED_META_KEY, ...credentials.map((c) => c.id)]);
  const total = Number(spent.total);
  const limits: Array<[string, string, number, string?]> = [
    ['gameCap', 'Most one game can cost', config.gameCap],
    ['dailyCap', 'Most in a day', config.dailyCap],
    [
      'totalCap',
      'Most in total',
      config.totalCap,
      'When this is spent, nobody can make games here until you raise it.',
    ],
  ];
  return (
    <>
      <div className="adm-head">
        <h1>Money</h1>
      </div>
      <div className="adm-money">
        <section aria-labelledby="today-title">
          <h2 id="today-title">Spent today</h2>
          <TodaySpend makers={makers} website={Number(spent.today)} dailyCap={config.dailyCap} />
          {makers.length > 0 && (
            <table className="adm-table">
              <thead>
                <tr>
                  <th scope="col">Who</th>
                  <th scope="col">Today</th>
                  <th scope="col">30 days</th>
                </tr>
              </thead>
              <tbody>
                {makers.map((maker) => (
                  <tr key={maker.key}>
                    <th scope="row">
                      {maker.href ? <Link href={maker.href}>{maker.name}</Link> : maker.name}
                    </th>
                    <td>${maker.today.toFixed(2)}</td>
                    <td>${maker.month.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="adm-sub">
            Estimated from what each service charges. Games a kiosk makes by itself, without the
            server, aren’t counted.
          </p>
        </section>
        <section aria-labelledby="limits-title">
          <h2 id="limits-title">Website limits</h2>
          <AdminForm action={saveLimitsAction}>
            <label className="adm-switch">
              <input type="checkbox" role="switch" name="enabled" defaultChecked={config.enabled} />
              <span>People can make games on the website</span>
            </label>
            {limits.map(([name, label, value, help]) => (
              <label key={name}>
                {label}, in dollars
                <input
                  className="adm-in"
                  type="number"
                  name={name}
                  min={0}
                  max={10000}
                  step="0.01"
                  required
                  defaultValue={value}
                />
                {help && <small>{help}</small>}
              </label>
            ))}
            <div>
              <Bar spent={total} limit={config.totalCap} label="Website spending in total" />
              <small>
                ${total.toFixed(2)} of ${config.totalCap} spent so far
              </small>
            </div>
            <label>
              A typical game costs, in dollars
              <input
                className="adm-in"
                type="number"
                name="gameEstimate"
                min={0.01}
                max={100}
                step="0.01"
                required
                defaultValue={config.gameEstimate}
              />
              <small>Used to work out “games left” on a friend’s link.</small>
            </label>
            <button type="submit" className="adm-btn main">
              Save limits
            </button>
          </AdminForm>
        </section>
      </div>
      <hr />
      <MetaKeys
        credentials={credentials}
        configured={kioskMetaEncryptionConfigured()}
        spending={spending}
      />
      <p className="adm-history">
        <Link href="/admin/history">History of admin changes</Link>
      </p>
    </>
  );
}
