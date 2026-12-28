import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name)! } : undefined),
  }),
}));
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_SECONDS,
  adminPassword,
  adminUserId,
  createAdminSession,
  getAdminIdentity,
  isAdminPassword,
  isAdminSession,
  requireAdminIdentity,
} from '../lib/admin-auth';

const PASSWORD = 'correct-horse-battery-staple';
beforeEach(() => {
  jar.clear();
  vi.stubEnv('SPARKADE_CREDIT_ENV', 'admin-test');
  vi.stubEnv('SPARKADE_ADMIN_PASSWORD', PASSWORD);
  vi.stubEnv('SPARKADE_ADMIN_USER_ID', undefined);
  vi.stubEnv('SPARKADE_ADMIN_USER_IDS', undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('admin password', () => {
  it('accepts only the configured password', () => {
    expect(isAdminPassword(PASSWORD)).toBe(true);
    expect(isAdminPassword(` ${PASSWORD}\n`)).toBe(true);
    for (const guess of ['', 'correct-horse', `${PASSWORD}x`, PASSWORD.toUpperCase()])
      expect(isAdminPassword(guess)).toBe(false);
  });
  it.each([undefined, '', '   ', 'too-short'])(
    'locks everyone out when the configured password is %j',
    (value) => {
      const session = createAdminSession();
      vi.stubEnv('SPARKADE_ADMIN_PASSWORD', value);
      expect(adminPassword()).toBeNull();
      expect(isAdminPassword(value ?? '')).toBe(false);
      expect(isAdminSession(session)).toBe(false);
      expect(() => createAdminSession()).toThrow();
    },
  );
});

it('accepts a short password only on a development server', () => {
  vi.stubEnv('SPARKADE_ADMIN_PASSWORD', 'password');
  for (const mode of ['production', 'test']) {
    vi.stubEnv('NODE_ENV', mode);
    expect(isAdminPassword('password')).toBe(false);
  }
  vi.stubEnv('NODE_ENV', 'development');
  expect(isAdminPassword('password')).toBe(true);
  expect(isAdminSession(createAdminSession())).toBe(true);
  vi.stubEnv('SPARKADE_ADMIN_PASSWORD', ' ');
  expect(isAdminPassword('')).toBe(false);
});

describe('admin session', () => {
  it('lasts 30 days', () => {
    const now = Date.now();
    const session = createAdminSession(now);
    expect(isAdminSession(session, now)).toBe(true);
    expect(isAdminSession(session, now + (ADMIN_SESSION_SECONDS - 5) * 1000)).toBe(true);
    expect(isAdminSession(session, now + (ADMIN_SESSION_SECONDS + 5) * 1000)).toBe(false);
    expect(isAdminSession(session, now - 3_600_000)).toBe(false);
  });
  it('rejects anything not signed with this password in this environment', () => {
    const session = createAdminSession();
    const [issued, signature] = session.split('.');
    for (const forged of [
      undefined,
      '',
      issued,
      `${Number(issued) + 1}.${signature}`,
      `${issued}.${'A'.repeat(43)}`,
      `${session}x`,
    ])
      expect(isAdminSession(forged)).toBe(false);
    vi.stubEnv('SPARKADE_CREDIT_ENV', 'another-environment');
    expect(isAdminSession(session)).toBe(false);
    vi.stubEnv('SPARKADE_CREDIT_ENV', 'admin-test');
    expect(isAdminSession(session)).toBe(true);
  });
  it('ends when the password changes', () => {
    const session = createAdminSession();
    vi.stubEnv('SPARKADE_ADMIN_PASSWORD', 'a-completely-new-password');
    expect(isAdminSession(session)).toBe(false);
  });
  it('is read from the cookie', async () => {
    expect(await getAdminIdentity()).toBeNull();
    await expect(requireAdminIdentity()).rejects.toThrow('sign in');
    jar.set(ADMIN_COOKIE, createAdminSession());
    expect(await requireAdminIdentity()).toEqual({ userId: 'admin' });
  });
});

it('files things under the configured ID, or the first one from before passwords', () => {
  expect(adminUserId()).toBe('admin');
  vi.stubEnv('SPARKADE_ADMIN_USER_IDS', ' user_old , user_other');
  expect(adminUserId()).toBe('user_old');
  vi.stubEnv('SPARKADE_ADMIN_USER_ID', 'user_new');
  expect(adminUserId()).toBe('user_new');
});
