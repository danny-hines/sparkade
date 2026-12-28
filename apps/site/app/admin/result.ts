/** What every admin action answers with. The page shows the message and follows `href`. */
export interface AdminResult {
  ok: boolean;
  message: string;
  href?: string;
}

export const done = (message: string, href?: string): AdminResult => ({ ok: true, message, href });
export const problem = (message: string): AdminResult => ({ ok: false, message });

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

/** A short ID from a form, or an empty string that matches nothing. */
export function shortId(form: FormData, name: string): string {
  const id = text(form, name).trim();
  return id.length <= 80 ? id : '';
}
