import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  jar: new Map<string, { value: string; options: Record<string, unknown> }>(),
  take: vi.fn(),
  forgive: vi.fn(),
  find: vi.fn(),
  link: vi.fn(),
  opened: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => mocks.jar.get(name),
    set: (name: string, value: string, options: Record<string, unknown>) =>
      mocks.jar.set(name, { value, options }),
    delete: (name: string) => mocks.jar.delete(name),
  }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock('../lib/db', () => ({ getSql: () => null }));
vi.mock('../lib/arcade-schema', () => ({ ensureArcadeSchema: vi.fn() }));
vi.mock('../lib/admin-audit', () => ({ adminAuditEvent: mocks.audit }));
vi.mock('../lib/rate-limit', () => ({
  GUESS_WINDOW_MINUTES: 10,
  requestNetwork: () => 'network',
  takeGuess: mocks.take,
  forgiveGuesses: mocks.forgive,
}));
vi.mock('../lib/friend-links', () => ({
  findFriendLink: mocks.find,
  getFriendLink: mocks.link,
  markFriendLinkOpened: mocks.opened,
}));
import { openFriendLinkAction, signInAdminAction, signOutAction } from '../app/session-actions';
import { ADMIN_COOKIE, createAdminSession, isAdminSession } from '../lib/admin-auth';
import { LINK_COOKIE, SIGNED_IN_COOKIE } from '../lib/site-access';

const PASSWORD = 'correct-horse-battery-staple';
const CODE = 'ABCD-EFGH-JKMN-PQRS';
const OTHER = 'STUV-WXYZ-2345-6789';
beforeEach(() => {
  vi.resetAllMocks();
  mocks.jar.clear();
  vi.stubEnv('SPARKADE_ADMIN_PASSWORD', PASSWORD);
  mocks.take.mockResolvedValue(true);
  mocks.find.mockImplementation(async (input: unknown) =>
    input === CODE
      ? { id: 'mom', label: 'Mom' }
      : input === OTHER
        ? { id: 'dad', label: 'Dad' }
        : null,
  );
  mocks.link.mockResolvedValue({ status: 'active', gamesMade: 0, gamesActive: 0 });
});
afterEach(() => vi.unstubAllEnvs());
function signIn(password: string, next = '') {
  const form = new FormData();
  form.set('password', password);
  form.set('next', next);
  return signInAdminAction({ error: '' }, form);
}
const holds = (name: string, value: string) => mocks.jar.set(name, { value, options: {} });

describe('admin sign-in', () => {
  it('starts a private session and returns to the page they wanted', async () => {
    holds(LINK_COOKIE, CODE);
    await expect(signIn(PASSWORD, '/admin/kiosks')).rejects.toThrow('REDIRECT:/admin/kiosks');
    const session = mocks.jar.get(ADMIN_COOKIE)!;
    expect(isAdminSession(session.value)).toBe(true);
    expect(session.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
    expect(mocks.jar.has(LINK_COOKIE)).toBe(false);
    expect(mocks.forgive).toHaveBeenCalledWith('admin-password', 'network');
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });
  it('never redirects off the site', async () => {
    for (const next of ['https://evil.example', '//evil.example', '/\\evil.example', ''])
      await expect(signIn(PASSWORD, next)).rejects.toThrow(/^REDIRECT:\/admin$/);
  });
  it('counts a wrong password and signs nobody in', async () => {
    expect((await signIn('wrong')).error).toContain('isn’t right');
    expect(mocks.take).toHaveBeenCalledWith('admin-password', 'network', 8);
    expect(mocks.forgive).not.toHaveBeenCalled();
    expect(mocks.jar.size).toBe(0);
  });
  it('refuses even the right password once locked out', async () => {
    mocks.take.mockResolvedValue(false);
    expect((await signIn(PASSWORD)).error).toContain('10 minutes');
    expect(mocks.jar.size).toBe(0);
  });
  it('is unavailable until a password is set', async () => {
    vi.stubEnv('SPARKADE_ADMIN_PASSWORD', '');
    expect((await signIn('')).error).toContain('No admin password');
    expect(mocks.jar.size).toBe(0);
  });
});

describe('opening a friend link', () => {
  it('signs a new person in and takes them to make their first game', async () => {
    expect(await openFriendLinkAction(CODE, null, false)).toEqual({ next: '/create' });
    expect(mocks.jar.get(LINK_COOKIE)).toMatchObject({
      value: CODE,
      options: { httpOnly: true, sameSite: 'lax' },
    });
    expect(mocks.jar.get(SIGNED_IN_COOKIE)!.options.httpOnly).toBeUndefined();
    expect(mocks.opened).toHaveBeenCalledWith('mom');
  });
  it('takes someone with games, or no way to make one, to their library', async () => {
    for (const link of [
      { status: 'active', gamesMade: 1, gamesActive: 0 },
      { status: 'active', gamesMade: 0, gamesActive: 1 },
      { status: 'expired', gamesMade: 0, gamesActive: 0 },
    ]) {
      mocks.link.mockResolvedValue(link);
      expect(await openFriendLinkAction(CODE, null, false)).toEqual({ next: '/me' });
    }
    expect(await openFriendLinkAction(CODE, '/play', false)).toEqual({ next: '/play' });
    expect(await openFriendLinkAction(CODE, 'https://evil.example', false)).toEqual({
      next: '/me',
    });
  });
  it('asks before replacing whoever is signed in, and changes nothing until they agree', async () => {
    holds(ADMIN_COOKIE, createAdminSession());
    expect(await openFriendLinkAction(CODE, null, false)).toEqual({
      ask: expect.stringContaining('admin'),
    });
    expect(mocks.jar.has(LINK_COOKIE)).toBe(false);
    expect(await openFriendLinkAction(CODE, null, true)).toEqual({ next: '/create' });
    expect(mocks.jar.has(ADMIN_COOKIE)).toBe(false);
    expect(await openFriendLinkAction(OTHER, null, false)).toEqual({
      ask: expect.stringContaining('different link'),
    });
    expect(mocks.jar.get(LINK_COOKIE)!.value).toBe(CODE);
  });
  it('reopens the same link without asking', async () => {
    holds(LINK_COOKIE, CODE);
    expect(await openFriendLinkAction(CODE, null, false)).toEqual({ next: '/create' });
  });
  it('counts wrong links toward a lockout', async () => {
    expect(await openFriendLinkAction('nonsense', null, false)).toEqual({
      error: expect.stringContaining('doesn’t work'),
    });
    expect(mocks.forgive).not.toHaveBeenCalled();
    mocks.take.mockResolvedValue(false);
    expect(await openFriendLinkAction(CODE, null, false)).toEqual({
      error: expect.stringContaining('Too many tries'),
    });
    expect(mocks.jar.size).toBe(0);
  });
});

it('signs out completely', async () => {
  for (const name of [ADMIN_COOKIE, LINK_COOKIE, SIGNED_IN_COOKIE]) holds(name, 'x');
  await expect(signOutAction()).rejects.toThrow('REDIRECT:/');
  expect(mocks.jar.size).toBe(0);
});
