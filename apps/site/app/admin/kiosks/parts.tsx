import type { KioskHealth } from '@/lib/admin-overview';

const HEALTH = {
  seen: 'Seen today',
  aging: 'Not seen today',
  quiet: 'Quiet for a week or more',
} as const;

export function StatusDot({ health }: { health: KioskHealth | 'off' }) {
  return (
    <i
      className={`adm-dot ${health}`}
      role="img"
      aria-label={health === 'off' ? 'Disconnected' : HEALTH[health]}
    />
  );
}

export function HiddenKiosksNotice({ count }: { count: number }) {
  if (!count) return null;
  const one = count === 1;
  return (
    <p className="adm-alert" role="alert">
      {one ? '1 paired kiosk is' : `${count} paired kiosks are`} filed under a different admin ID,
      so you can’t manage {one ? 'it' : 'them'} here. Set SPARKADE_ADMIN_USER_ID to the ID{' '}
      {one ? 'it was' : 'they were'} paired under.
    </p>
  );
}
