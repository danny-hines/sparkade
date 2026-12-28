import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../lib/admin-auth', () => ({ getAdminIdentity: vi.fn(), requireAdminIdentity: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('workflow/api', () => ({ start: vi.fn() }));
vi.mock('../workflows/generate-game', () => ({ generateGameWorkflow: vi.fn() }));
vi.mock('../lib/db', () => ({ getSql: vi.fn() }));
vi.mock('../lib/arcade', () => ({
  ArcadeError: class extends Error {},
  ensureArcadeSchema: vi.fn(),
  env: () => 'test',
}));
vi.mock('../lib/admin-games', () => ({ ADMIN_GAME_LIMIT: 3, adminGameDetails: vi.fn() }));
vi.mock('../lib/website-generation', () => ({ reviewWebsiteGame: vi.fn() }));
vi.mock('../lib/kiosk-meta-credentials', () => ({
  listKioskMetaAssignments: vi.fn(),
  assignKioskMetaCredential: vi.fn(),
  clearKioskMetaCredential: vi.fn(),
}));
vi.mock('../lib/kiosks', async () => ({
  isFeedVisibility: (value: string) => ['listed', 'unlisted'].includes(value),
  normalizeKioskName: (value: string) => value.trim() || null,
  PairingCodeError: class extends Error {},
  claimKioskPairing: vi.fn(),
  updateManagedKiosk: vi.fn(),
  revokeManagedKiosk: vi.fn(),
}));
vi.mock('../lib/public-games', () => ({ setPublicGameFeedVisibility: vi.fn() }));
vi.mock('../lib/friend-links', () => ({
  FriendLinkError: class extends Error {},
  createFriendLink: vi.fn(),
  updateFriendLink: vi.fn(),
  addToFriendLink: vi.fn(),
  replaceFriendLink: vi.fn(),
  turnOffFriendLink: vi.fn(),
}));
import { getAdminIdentity, requireAdminIdentity } from '../lib/admin-auth';
import { getAdminPageIdentity } from '../app/admin/page-access';
import {
  disconnectKioskAction,
  pairKioskAction,
  saveKioskAction,
} from '../app/admin/kiosks/actions';
import {
  gameDetailsAction,
  reviewGameAction,
  setGamesVisibilityAction,
  startStuckGamesAction,
  takeDownGameAction,
} from '../app/admin/games/actions';
import {
  addMoneyAction,
  createLinkAction,
  replaceLinkAction,
  saveLinkAction,
  turnOffLinkAction,
} from '../app/admin/friends/actions';
import { saveLimitsAction } from '../app/admin/money/actions';
import { adminSections } from '../app/admin/sections';
import { adminGameDetails } from '../lib/admin-games';
import { ArcadeError } from '../lib/arcade';
import { getSql } from '../lib/db';
import * as links from '../lib/friend-links';
import { claimKioskPairing, revokeManagedKiosk, updateManagedKiosk } from '../lib/kiosks';
import { setPublicGameFeedVisibility } from '../lib/public-games';
import { reviewWebsiteGame } from '../lib/website-generation';

const identity = { userId: 'admin-one' };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAdminIdentity).mockResolvedValue(identity);
  vi.mocked(claimKioskPairing).mockResolvedValue({
    id: 'kiosk-new',
    name: 'Test cabinet',
  } as Awaited<ReturnType<typeof claimKioskPairing>>);
  vi.mocked(revokeManagedKiosk).mockResolvedValue(true);
  vi.mocked(setPublicGameFeedVisibility).mockImplementation(async (ids) => ids.length);
});
function form(extra: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    code: 'BCDF-GHJK',
    name: 'Test cabinet',
    kioskId: 'kiosk-one',
    gameId: 'bcd2345',
    jobId: 'job-one',
    visibility: 'listed',
    decision: 'approve-output',
    reason: 'Because',
    id: 'link-one',
    label: 'Mom',
    limitUsd: '5',
    amountUsd: '5',
    // The person acting always comes from the sign-in, never from the form.
    ownerUserId: 'someone-else',
    actorUserId: 'someone-else',
    ...extra,
  }))
    data.set(key, value);
  return data;
}

describe('admin page access', () => {
  it('preserves the requested page through guest sign-in', async () => {
    vi.mocked(getAdminIdentity).mockResolvedValue(null);
    await expect(getAdminPageIdentity('/admin/games/bcd2345')).rejects.toThrow(
      'REDIRECT:/admin/sign-in?next=%2Fadmin%2Fgames%2Fbcd2345',
    );
  });
  it('returns the verified admin identity for data scoping', async () => {
    vi.mocked(getAdminIdentity).mockResolvedValue(identity);
    expect(await getAdminPageIdentity('/admin/kiosks')).toEqual(identity);
  });
  it('keeps the address kiosks tell people to open', () => {
    expect(adminSections.map((section) => section.href)).toContain('/admin/kiosks');
  });
});

describe('admin actions', () => {
  it.each([
    ['pair', pairKioskAction],
    ['save a kiosk', saveKioskAction],
    ['disconnect', disconnectKioskAction],
    ['show or hide games', setGamesVisibilityAction],
    ['take down', takeDownGameAction],
    ['review', reviewGameAction],
    ['start stuck games', startStuckGamesAction],
    ['make a link', createLinkAction],
    ['save a link', saveLinkAction],
    ['add money', addMoneyAction],
    ['replace a link', replaceLinkAction],
    ['turn off a link', turnOffLinkAction],
    ['save limits', saveLimitsAction],
  ] as const)('%s needs the admin', async (_label, action) => {
    vi.mocked(requireAdminIdentity).mockRejectedValue(new Error('Access denied'));
    await expect(action(form())).rejects.toThrow('Access denied');
    for (const mutation of [
      claimKioskPairing,
      updateManagedKiosk,
      revokeManagedKiosk,
      setPublicGameFeedVisibility,
      reviewWebsiteGame,
      links.createFriendLink,
      links.updateFriendLink,
      links.addToFriendLink,
      links.replaceFriendLink,
      links.turnOffFriendLink,
      getSql,
    ])
      expect(mutation).not.toHaveBeenCalled();
  });
  it('keeps what a friend asked for behind the sign-in', async () => {
    vi.mocked(requireAdminIdentity).mockRejectedValue(new Error('Access denied'));
    await expect(gameDetailsAction('bcd2345')).rejects.toThrow('Access denied');
    expect(adminGameDetails).not.toHaveBeenCalled();
  });

  it('opens a kiosk’s page once it is paired, and explains when it can’t be', async () => {
    expect(await pairKioskAction(form({ listed: 'on' }))).toEqual({
      ok: true,
      message: 'Test cabinet is paired.',
      href: '/admin/kiosks/kiosk-new',
    });
    expect(claimKioskPairing).toHaveBeenCalledWith({
      code: 'BCDF-GHJK',
      name: 'Test cabinet',
      ownerUserId: 'admin-one',
      defaultFeedVisibility: 'listed',
    });
    vi.mocked(claimKioskPairing).mockRejectedValue(new Error('connection details'));
    expect(await pairKioskAction(form())).toEqual({
      ok: false,
      message: 'Could not pair that kiosk.',
    });
  });

  it('only disconnects the admin’s own kiosk', async () => {
    expect(await disconnectKioskAction(form())).toMatchObject({ ok: true, href: '/admin/kiosks' });
    expect(revokeManagedKiosk).toHaveBeenCalledWith('kiosk-one', 'admin-one');
    vi.mocked(revokeManagedKiosk).mockResolvedValue(false);
    expect(await disconnectKioskAction(form())).toMatchObject({ ok: false });
  });

  it('shows or hides several games at once and says which it left alone', async () => {
    const data = form({ visibility: 'unlisted' });
    data.append('gameId', 'second');
    data.append('gameId', 'second');
    vi.mocked(setPublicGameFeedVisibility).mockResolvedValue(1);
    expect(await setGamesVisibilityAction(data)).toEqual({
      ok: true,
      message: '1 game is now link only. 1 left alone, because friends decide for their own.',
    });
    expect(setPublicGameFeedVisibility).toHaveBeenCalledWith(['bcd2345', 'second'], 'unlisted');
    vi.mocked(setPublicGameFeedVisibility).mockResolvedValue(0);
    expect(await setGamesVisibilityAction(form())).toMatchObject({ ok: false });
    vi.mocked(setPublicGameFeedVisibility).mockClear();
    expect(await setGamesVisibilityAction(form({ visibility: 'secret' }))).toMatchObject({
      ok: false,
    });
    expect(setPublicGameFeedVisibility).not.toHaveBeenCalled();
  });

  it('takes a game down with the reason, and never through the review form', async () => {
    vi.mocked(reviewWebsiteGame).mockResolvedValue(null as never);
    expect(await takeDownGameAction(form())).toMatchObject({ ok: true, message: 'Taken down.' });
    expect(reviewWebsiteGame).toHaveBeenCalledWith(
      'admin-one',
      'job-one',
      'takedown',
      '',
      'Because',
    );
    vi.mocked(reviewWebsiteGame).mockClear();
    expect(await reviewGameAction(form({ decision: 'takedown' }))).toMatchObject({ ok: false });
    expect(reviewWebsiteGame).not.toHaveBeenCalled();
  });

  it('repeats only problems written for the admin', async () => {
    vi.mocked(reviewWebsiteGame).mockRejectedValue(new ArcadeError('Say why first.'));
    expect(await takeDownGameAction(form())).toEqual({ ok: false, message: 'Say why first.' });
    vi.mocked(reviewWebsiteGame).mockRejectedValue(new Error('connection details'));
    expect((await takeDownGameAction(form())).message).not.toContain('connection details');
  });

  it('opens a new link’s page, and says the new limit after adding money', async () => {
    vi.mocked(links.createFriendLink).mockResolvedValue({
      id: 'link-new',
      code: 'secret-code',
    } as unknown as Awaited<ReturnType<typeof links.createFriendLink>>);
    const made = await createLinkAction(form());
    expect(made).toMatchObject({ ok: true, href: '/admin/friends/link-new' });
    expect(JSON.stringify(made)).not.toContain('secret-code');
    vi.mocked(links.addToFriendLink).mockResolvedValue(10);
    expect(await addMoneyAction(form())).toEqual({
      ok: true,
      message: 'The limit is now $10.00.',
    });
    expect(links.addToFriendLink).toHaveBeenCalledWith('link-one', 5, 'admin-one');
  });
});
