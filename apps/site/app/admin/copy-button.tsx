'use client';

import { useState } from 'react';
import { useAdminAction } from './feedback';

/** Copies a page's full address, or shows it to copy by hand if the browser refuses. */
export function CopyButton({
  path,
  label,
  copied,
  className = 'adm-btn',
}: {
  path: string;
  /** Read out in place of "Copy link", so each button in a list is different. */
  label?: string;
  copied: string;
  className?: string;
}) {
  const { show } = useAdminAction();
  const [manual, setManual] = useState<string | null>(null);
  if (manual)
    return (
      <input
        className="adm-in"
        aria-label={label ?? 'Link'}
        readOnly
        value={manual}
        autoFocus
        onFocus={(event) => event.target.select()}
      />
    );
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      onClick={async () => {
        const url = window.location.origin + path;
        try {
          await navigator.clipboard.writeText(url);
          show({ ok: true, message: copied });
        } catch {
          setManual(url);
        }
      }}
    >
      Copy link
    </button>
  );
}
