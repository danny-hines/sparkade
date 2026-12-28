import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { siteEnvironment } from './environment';

export const ADMIN_COOKIE = 'sparkade_admin';
export const ADMIN_SESSION_SECONDS = 30 * 24 * 60 * 60;
export const MIN_ADMIN_PASSWORD_LENGTH = 16;

export interface AdminIdentity {
  userId: string;
}

/**
 * Null when no usable password is set: then nobody can sign in as the admin. Any
 * length works with `next dev`, which only ever runs on a developer's machine.
 */
export function adminPassword(): string | null {
  const password = (process.env.SPARKADE_ADMIN_PASSWORD ?? '').trim();
  const shortest = process.env.NODE_ENV === 'development' ? 1 : MIN_ADMIN_PASSWORD_LENGTH;
  return password.length >= shortest ? password : null;
}

/**
 * The ID the admin's kiosks, saved API keys, and games are filed under. The
 * plural variable is the one the site used before it had an admin password.
 */
export function adminUserId(): string {
  const configured =
    process.env.SPARKADE_ADMIN_USER_ID ?? process.env.SPARKADE_ADMIN_USER_IDS?.split(',')[0] ?? '';
  return configured.trim() || 'admin';
}

const digest = (value: string) => createHash('sha256').update(value).digest();

export function isAdminPassword(guess: string): boolean {
  const password = adminPassword();
  return password !== null && timingSafeEqual(digest(guess.trim()), digest(password));
}

// Sessions are signed with a key made from the password, so changing the
// password ends every one of them. scrypt keeps a stolen cookie from being a
// quick way to test passwords; it runs once per server and password.
let signing: { password: string; environment: string; key: Buffer } | null = null;
function signature(password: string, issued: string): Buffer {
  const environment = siteEnvironment();
  if (signing?.password !== password || signing.environment !== environment)
    signing = {
      password,
      environment,
      key: scryptSync(password, `sparkade-admin-session:${environment}`, 32),
    };
  return createHmac('sha256', signing.key).update(issued).digest();
}

export function createAdminSession(now = Date.now()): string {
  const password = adminPassword();
  if (!password) throw new Error('No admin password is configured.');
  const issued = String(Math.floor(now / 1000));
  return `${issued}.${signature(password, issued).toString('base64url')}`;
}

export function isAdminSession(value: string | undefined, now = Date.now()): boolean {
  const password = adminPassword();
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(value ?? '');
  if (!password || !match) return false;
  const age = Math.floor(now / 1000) - Number(match[1]);
  if (age < -60 || age > ADMIN_SESSION_SECONDS) return false;
  return timingSafeEqual(Buffer.from(match[2], 'base64url'), signature(password, match[1]));
}

export async function getAdminIdentity(): Promise<AdminIdentity | null> {
  const session = (await cookies()).get(ADMIN_COOKIE)?.value;
  return isAdminSession(session) ? { userId: adminUserId() } : null;
}

export async function requireAdminIdentity(): Promise<AdminIdentity> {
  const identity = await getAdminIdentity();
  if (!identity) throw new Error('You must sign in to manage Sparkade.');
  return identity;
}
