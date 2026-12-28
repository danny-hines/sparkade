import type { Metadata } from 'next';
import Link from 'next/link';
import { safeReturnPath } from '@/lib/return-path';
import { getSiteMember } from '@/lib/site-access';
import { AuthCard } from '../components/auth-card';
import { OpenLink } from './open-link';

export const metadata: Metadata = {
  // This is what a link looks like when it is pasted into a message.
  title: 'Make your own game',
  description: 'Turn an idea into a retro game you can play and share.',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function JoinPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const member = await getSiteMember();
  return (
    <AuthCard kicker="By invitation" title="Make your own game.">
      <OpenLink next={safeReturnPath(next, '') || null} signedIn={member !== null} />
      <p className="auth-footer">
        <Link href="/play">Play shared games</Link>
      </p>
    </AuthCard>
  );
}
