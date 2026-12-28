'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { openFriendLinkAction } from '../session-actions';

type State =
  | { step: 'opening' }
  | { step: 'ask'; code: string; question: string }
  | { step: 'paste'; error?: string };

/**
 * Opens the code after `#` in the address. Without one, asks for the link. The
 * code is taken out of the address at once, so it does not stay in history or
 * get shared along with the page.
 */
export function OpenLink({ next, signedIn }: { next: string | null; signedIn: boolean }) {
  const [state, setState] = useState<State>({ step: 'opening' });
  const started = useRef(false);

  const open = useCallback(
    async (code: string, replace = false) => {
      setState({ step: 'opening' });
      try {
        const result = await openFriendLinkAction(code, next, replace);
        // A full page load, so every part of the site picks up who is signed in.
        if ('next' in result) window.location.replace(result.next);
        else if ('ask' in result) setState({ step: 'ask', code, question: result.ask });
        else setState({ step: 'paste', error: result.error });
      } catch {
        setState({ step: 'paste', error: 'Could not open your link. Please try again.' });
      }
    },
    [next],
  );

  useEffect(() => {
    function read() {
      const code = window.location.hash.slice(1);
      if (code) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        void open(code);
      } else if (!started.current) setState({ step: 'paste' });
      started.current = true;
    }
    read();
    // Pasting another link into this page's address bar changes only the hash.
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [open]);

  if (state.step === 'opening')
    return (
      <p className="auth-panel" role="status">
        Opening your link…
        <noscript> Turn on JavaScript to continue.</noscript>
      </p>
    );
  if (state.step === 'ask')
    return (
      <div className="auth-form">
        <p className="auth-panel" role="status">
          {state.question}
        </p>
        <button className="auth-button" type="button" onClick={() => void open(state.code, true)}>
          Open this link
        </button>
        <a className="auth-secondary" href="/me">
          Stay signed in
        </a>
      </div>
    );
  return (
    <form
      className="auth-form"
      onSubmit={(event) => {
        event.preventDefault();
        void open(String(new FormData(event.currentTarget).get('link') ?? ''));
      }}
    >
      {signedIn ? (
        <p>
          You’re already in. <a href="/me">Go to your arcade →</a>
        </p>
      ) : (
        <p>Making games needs a personal link. Open the one you were sent, or paste it here.</p>
      )}
      <label htmlFor="link">Your link</label>
      <input
        id="link"
        name="link"
        type="text"
        required
        maxLength={500}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-describedby={state.error ? 'link-error' : undefined}
        aria-invalid={Boolean(state.error)}
      />
      {state.error && (
        <p id="link-error" className="auth-error" role="alert">
          {state.error}
        </p>
      )}
      <button className="auth-button" type="submit">
        Open link
      </button>
    </form>
  );
}
