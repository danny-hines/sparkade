'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { playHref, type PlayQuery } from './play-href';

export function PlayFilters({
  q,
  type,
  sort,
  types,
}: PlayQuery & { types: Array<{ id: string; label: string }> }) {
  const router = useRouter();
  const [text, setText] = useState(q);
  const [pending, start] = useTransition();
  const sent = useRef(q);

  // The back button and links change the search too.
  useEffect(() => {
    if (q === sent.current) return;
    sent.current = q;
    setText(q);
  }, [q]);

  useEffect(() => {
    const wanted = text.trim();
    if (wanted === sent.current) return;
    const timer = window.setTimeout(() => {
      sent.current = wanted;
      start(() => router.replace(playHref({ q: wanted, type, sort }), { scroll: false }));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [router, sort, text, type]);

  return (
    <form className="play-filters" action="/play" role="search" aria-busy={pending}>
      <div className="play-head">
        <h1>Play</h1>
        <input
          className="arc-input"
          type="search"
          name="q"
          aria-label="Search games"
          placeholder="Search games"
          value={text}
          maxLength={120}
          onChange={(event) => setText(event.target.value)}
        />
        <select
          className="arc-input"
          name="sort"
          aria-label="Sort by"
          value={sort}
          onChange={(event) =>
            start(() => router.push(playHref({ q: text.trim(), type, sort: event.target.value })))
          }
        >
          <option value="recent">Newest</option>
          <option value="plays">Most played</option>
          <option value="likes">Most liked</option>
        </select>
      </div>
      {type && <input type="hidden" name="type" value={type} />}
      <nav className="arc-tabs" aria-label="Game type">
        {[{ id: '', label: 'All' }, ...types].map((option) => (
          <Link
            key={option.id}
            href={playHref({ q: text.trim(), type: option.id, sort })}
            scroll={false}
            aria-current={option.id === type ? 'page' : undefined}
          >
            {option.label}
          </Link>
        ))}
      </nav>
    </form>
  );
}
