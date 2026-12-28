'use client';

import { useState } from 'react';

export function CopyLinkButton({ path, label }: { path: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  return (
    <div className="admin-copy-link">
      <button
        type="button"
        aria-label={`Copy link for ${label}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(window.location.origin + path);
            setState('copied');
            window.setTimeout(() => setState('idle'), 2000);
          } catch {
            setState('manual');
          }
        }}
      >
        {state === 'copied' ? 'Copied' : 'Copy link'}
      </button>
      {state === 'manual' && (
        <label>
          Copy this link:
          <input
            readOnly
            value={window.location.origin + path}
            onFocus={(event) => event.target.select()}
          />
        </label>
      )}
    </div>
  );
}
