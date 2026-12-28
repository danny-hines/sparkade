import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from 'node:crypto';

// No look-alike characters: people sometimes read these aloud or retype them.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 16;
const MIN_SECRET_LENGTH = 32;

export class LinkSecretError extends Error {}

const grouped = (raw: string) => raw.match(/.{4}/g)!.join('-');

export function generateLinkCode(): string {
  return grouped(
    Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''),
  );
}

/** Accepts the code on its own, in any case or spacing, or the whole link it came in. */
export function parseLinkCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 500) return null;
  const raw = input
    .slice(input.lastIndexOf('#') + 1)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (raw.length !== LENGTH || [...raw].some((char) => !ALPHABET.includes(char))) return null;
  return grouped(raw);
}

export const linkCodeDigest = (code: string) => createHash('sha256').update(code).digest('hex');

/** The code follows `#`, which browsers never send, so it stays out of server logs. */
export const linkPath = (code: string) => `/join#${code}`;

export function linkSecretConfigured(): boolean {
  return (process.env.SPARKADE_INVITE_CODE_SECRET ?? '').length >= MIN_SECRET_LENGTH;
}

function secretKey(): Buffer {
  if (!linkSecretConfigured())
    throw new LinkSecretError(
      `Set SPARKADE_INVITE_CODE_SECRET to at least ${MIN_SECRET_LENGTH} random characters to use friend links.`,
    );
  return createHash('sha256').update(process.env.SPARKADE_INVITE_CODE_SECRET!).digest();
}

/** Codes are stored encrypted, so the admin can copy a link again later. */
export function encryptLinkCode(code: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(), iv);
  const text = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]).toString('base64');
}

/** Null when the stored code was encrypted with a different secret. */
export function decryptLinkCode(stored: string): string | null {
  const key = secretKey();
  const raw = Buffer.from(stored, 'base64');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
