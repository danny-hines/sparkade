'use client';

import { useState, type ReactNode } from 'react';

/** A game's picture, or `children` when there is none or it can't be loaded. */
export function Cover({
  src,
  className,
  children = null,
}: {
  src: string | null;
  className?: string;
  children?: ReactNode;
}) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return children;
  return (
    <img
      // It can fail before the page is ready to hear about it.
      ref={(image) => {
        if (image?.complete && !image.naturalWidth) setBroken(true);
      }}
      className={className}
      src={src}
      alt=""
      loading="lazy"
      onError={() => setBroken(true)}
    />
  );
}
