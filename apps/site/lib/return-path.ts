/** Only these pages may be returned to after someone signs in. */
export function safeReturnPath(value: unknown, fallback = '/me'): string {
  if (typeof value !== 'string' || value.length > 500) return fallback;
  if (!/^\/(?:me|create|play|admin|p|u)(?:[/?#]|$)/.test(value)) return fallback;
  if (
    /[\\\s%]/.test(value) ||
    value.includes('//') ||
    [...value].some((char) => char.charCodeAt(0) < 32)
  )
    return fallback;
  const url = new URL(value, 'https://sparkade.invalid');
  // Reject dot segments, even if the result happened to stay on this site.
  if (url.pathname !== value.split(/[?#]/)[0]) return fallback;
  return value;
}
