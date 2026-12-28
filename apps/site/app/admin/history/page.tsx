import Link from 'next/link';
import { ensureArcadeSchema, env } from '@/lib/arcade';
import { getSql } from '@/lib/db';
import { ago } from '@/lib/relative-time';
import { getAdminPageIdentity } from '../page-access';

export const metadata = { title: 'Admin · History' };
export const dynamic = 'force-dynamic';

const WORDS: Record<string, string> = {
  'sign-in': 'Signed in',
  'create-link': 'Made a friend link',
  'update-link': 'Changed a friend link',
  'add-to-link': 'Added money to a friend link',
  'replace-link': 'Replaced a friend link',
  'turn-off-link': 'Turned off a friend link',
  'creation-settings': 'Changed the website limits',
  takedown: 'Took down a game',
  reject: 'Turned down a game',
  'approve-input': 'Approved an idea',
  'approve-output': 'Approved a game',
};

export default async function HistoryPage() {
  if (!(await getAdminPageIdentity('/admin/history'))) return null;
  await ensureArcadeSchema();
  const events =
    await getSql()`SELECT e.id,e.action,e.created_at,e.details_json->>'reason' AS reason,
      COALESCE(l.label,p.title,e.details_json->>'label') AS about
    FROM admin_audit_events e
    LEFT JOIN friend_links l ON e.target_type='friend-link' AND l.environment=e.environment AND l.id=e.target_id
    LEFT JOIN public_games p ON e.target_type='website-game' AND p.id=e.target_id
    WHERE e.environment=${env()} ORDER BY e.created_at DESC,e.id LIMIT 100`;
  return (
    <>
      <Link className="adm-back" href="/admin/money">
        ‹ Money
      </Link>
      <div className="adm-head">
        <h1>History</h1>
      </div>
      <ul className="adm-lines history">
        {events.map((event) => (
          <li key={event.id}>
            <span>
              {WORDS[event.action] ?? String(event.action).replaceAll('-', ' ')}
              {event.about && <b> {event.about}</b>}
              {event.reason && <small>{event.reason}</small>}
            </span>
            <time className="adm-sub" dateTime={new Date(event.created_at).toISOString()}>
              {ago(new Date(event.created_at).toISOString())}
            </time>
          </li>
        ))}
      </ul>
      {!events.length && (
        <p className="adm-sub">Changes to friend links, limits and friends’ games show up here.</p>
      )}
    </>
  );
}
