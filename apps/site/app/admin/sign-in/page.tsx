import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { adminPassword, MIN_ADMIN_PASSWORD_LENGTH } from '@/lib/admin-auth';
import { safeReturnPath } from '@/lib/return-path';
import { AuthCard } from '../../components/auth-card';
import { adminPageIdentity } from '../page-access';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Admin sign-in', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

export default async function AdminSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const next = safeReturnPath((await searchParams).next, '/admin');
  if (await adminPageIdentity()) redirect(next);
  return (
    <AuthCard kicker="Admin" title="Behind the counter.">
      {adminPassword() ? (
        <SignInForm next={next} />
      ) : (
        <p className="auth-panel">
          This site’s admin password is missing or too short. Set SPARKADE_ADMIN_PASSWORD to at
          least {MIN_ADMIN_PASSWORD_LENGTH} characters, then redeploy.
        </p>
      )}
    </AuthCard>
  );
}
