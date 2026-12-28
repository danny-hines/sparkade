import Link from 'next/link';
import type { ReactNode } from 'react';

export function AuthCard({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-page">
      <div className="ambient-grid" aria-hidden="true" />
      <div className="ambient-glow ambient-glow-cyan" aria-hidden="true" />
      <section className="auth-card">
        <Link className="brand" href="/" aria-label="Sparkade home">
          <span className="brand-mark" aria-hidden="true">
            <span />
          </span>
          <span className="brand-word">Sparkade</span>
        </Link>
        <div className="auth-heading">
          <span>{kicker}</span>
          <h1>{title}</h1>
        </div>
        {children}
      </section>
    </main>
  );
}
