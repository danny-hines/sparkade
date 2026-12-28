'use client';

import { useEffect, useState } from 'react';
import type { PublicGame } from '@/lib/public-games';
import {
  getPublicGameDisplayTitle,
  getPublicGameShareDescription,
  getPublicGameSharePath,
} from '@/lib/public-game-sharing';

async function copyText(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    return;
  } catch {
    // Older browsers, and any that refuse, still copy selected text.
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('Copy command was rejected');
}

/** Opens the phone's own share menu. Anywhere else, copies the link. */
export function ShareButton({ game, className }: { game: PublicGame; className: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);

  useEffect(() => {
    if (copied === null) return;
    const timeout = window.setTimeout(() => setCopied(null), 2600);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const share = async () => {
    const url = new URL(getPublicGameSharePath(game), window.location.origin).toString();
    if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({
          title: getPublicGameDisplayTitle(game),
          text: getPublicGameShareDescription(game),
          url,
        });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    await copyText(url).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <button className={className} onClick={share} type="button">
      <span role="status">
        {copied === null ? 'Share' : copied ? 'Link copied' : 'Couldn’t copy'}
      </span>
    </button>
  );
}
