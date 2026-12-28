export type PlayQuery = { q: string; type: string; sort: string; page?: number };

/** Leaves out anything that is already the default, so the address stays short. */
export function playHref({ q, type, sort, page = 1 }: PlayQuery) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (type) params.set('type', type);
  if (sort && sort !== 'recent') params.set('sort', sort);
  if (page > 1) params.set('page', String(page));
  return params.size ? `/play?${params}` : '/play';
}
