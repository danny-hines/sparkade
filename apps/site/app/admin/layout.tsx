import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { NotificationBell } from '../components/notifications';
import { SignOutButton } from '../components/sign-out-button';
import { AdminNav } from './admin-nav';
import { AdminFeedback } from './feedback';
import { adminPageIdentity } from './page-access';
import './admin.css';

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  const identity = await adminPageIdentity();
  // Anonymous page guards redirect to sign-in with their exact return URL.
  if (!identity) return <>{children}</>;
  return (
    <div className="adm">
      <a href="#admin-content" className="adm-skip">
        Skip to content
      </a>
      <header className="adm-top">
        <div className="adm-wrap">
          <Link className="arc-brand" href="/admin" aria-label="Sparkade admin home">
            <span className="arc-brand-mark" aria-hidden="true">
              <span />
            </span>
            <span className="arc-brand-word">Sparkade</span>
          </Link>
          <AdminNav />
          <div className="adm-top-end">
            <Link href="/">View site</Link>
            <NotificationBell />
            <SignOutButton />
          </div>
        </div>
      </header>
      <AdminFeedback>
        <main id="admin-content" className="adm-wrap adm-main">
          {children}
        </main>
      </AdminFeedback>
    </div>
  );
}
