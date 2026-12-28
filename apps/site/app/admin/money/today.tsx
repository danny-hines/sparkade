import type { MakerSpend } from '@/lib/admin-overview';

/** Midnight UTC, which is when the website's daily limit starts again. */
export function dayResets(now = new Date()) {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next.toLocaleTimeString('en-US', {
    timeZone: 'America/Los_Angeles',
    hour: 'numeric',
  });
}

export function Bar({ spent, limit, label }: { spent: number; limit: number; label: string }) {
  return (
    <progress
      className={`adm-bar ${limit && spent >= limit * 0.8 ? 'high' : ''}`}
      value={Math.min(spent, limit)}
      max={limit || 1}
      aria-label={label}
    />
  );
}

/** The daily limit covers only games made on the website, so kiosks are kept apart from it. */
export function TodaySpend({
  makers,
  website,
  dailyCap,
}: {
  makers: MakerSpend[];
  website: number;
  dailyCap: number;
}) {
  const kiosks = makers
    .filter((maker) => maker.kind === 'kiosk')
    .reduce((sum, maker) => sum + maker.today, 0);
  return (
    <>
      <p className="adm-big">${(website + kiosks).toFixed(2)}</p>
      <dl className="adm-split">
        <div>
          <dt>Website</dt>
          <dd>
            ${website.toFixed(2)} <span className="adm-sub">of ${dailyCap} a day</span>
          </dd>
        </div>
        <Bar spent={website} limit={dailyCap} label="Website spending today" />
        <div>
          <dt>Kiosks</dt>
          <dd>${kiosks.toFixed(2)}</dd>
        </div>
      </dl>
      <p className="adm-sub">Starts again at {dayResets()} Pacific.</p>
    </>
  );
}
