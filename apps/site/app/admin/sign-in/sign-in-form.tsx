'use client';

import { useActionState } from 'react';
import { signInAdminAction } from '../../session-actions';

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signInAdminAction, { error: '' });
  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="next" value={next} />
      {/* Lets password managers save this under a name. */}
      <input type="text" name="username" value="admin" autoComplete="username" readOnly hidden />
      <label htmlFor="password">Password</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        autoFocus
        aria-describedby={state.error ? 'password-error' : undefined}
        aria-invalid={Boolean(state.error)}
      />
      {state.error && (
        <p id="password-error" className="auth-error" role="alert">
          {state.error}
        </p>
      )}
      <button className="auth-button" type="submit" disabled={pending}>
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
