import { describe, expect, it, vi } from 'vitest';
vi.mock('../lib/db', () => ({ getSql: vi.fn() }));
import { adminGameState } from '../lib/admin-games';
import { attentionList, kioskHealth, newestKioskVersion } from '../lib/admin-overview';
import type { FriendLink } from '../lib/friend-links';
import type { ManagedKiosk } from '../lib/kiosks';
import { age, ago } from '../lib/relative-time';
import { playHref } from '../app/play/play-href';
import { dayResets } from '../app/admin/money/today';

const now = Date.parse('2026-12-27T20:00:00Z');
const before = (days: number) => new Date(now - days * 86_400_000).toISOString();
const runtime = (versionCode: number, channel: 'stable' | 'pilot' = 'stable') => ({
  platform: 'portal',
  version: `0.${versionCode}.0`,
  versionCode,
  model: 'Portal 10',
  channel,
  updateState: 'current',
});
const kiosk = (id: string, extra: object = {}) =>
  ({
    id,
    name: `Kiosk ${id}`,
    lastSeenAt: before(0),
    revokedAt: null,
    runtime: null,
    ...extra,
  }) as unknown as ManagedKiosk;
const quietDay = {
  kiosks: [],
  links: [],
  spend: { today: 0, total: 0 },
  caps: { enabled: true, dailyCap: 10, totalCap: 100 },
  pausedKeys: [],
  failedBy: [],
  review: [],
  now,
};

describe('what Home points out', () => {
  it('is empty when all is well', () => {
    expect(
      attentionList({
        ...quietDay,
        kiosks: [kiosk('a', { runtime: runtime(6) }), kiosk('b', { lastSeenAt: before(3) })],
        links: [
          { id: 'x', status: 'active' } as FriendLink,
          { id: 'y', status: 'off' } as FriendLink,
        ],
      }),
    ).toEqual([]);
  });
  it('names a kiosk that went quiet, but not one that was disconnected', () => {
    const list = attentionList({
      ...quietDay,
      kiosks: [
        kiosk('a', { lastSeenAt: before(19.5) }),
        kiosk('b', { lastSeenAt: null }),
        kiosk('c', { lastSeenAt: before(40), revokedAt: before(30) }),
      ],
    });
    expect(list.map((item) => item.title)).toEqual([
      'Kiosk a has been quiet for 19 days',
      'Kiosk b has never checked in',
    ]);
    expect(list[0].href).toBe('/admin/kiosks/a');
  });
  it('compares versions only with kiosks that report one and are still connected', () => {
    const kiosks = [
      kiosk('new', { runtime: runtime(6, 'pilot') }),
      kiosk('old', { runtime: runtime(4) }),
      kiosk('pi'),
      kiosk('gone', { runtime: runtime(9), revokedAt: before(1) }),
    ];
    expect(newestKioskVersion(kiosks)?.versionCode).toBe(6);
    expect(attentionList({ ...quietDay, kiosks })).toMatchObject([
      { key: 'older', title: '1 kiosk is on an older version' },
    ]);
  });
  it('warns before website money runs out, and only while people can make games', () => {
    const spent = { ...quietDay, spend: { today: 8, total: 100 } };
    expect(attentionList(spent).map((item) => item.title)).toEqual([
      'The website has used all its money',
      'The website is close to today’s limit',
    ]);
    expect(attentionList({ ...spent, caps: { ...spent.caps, enabled: false } })).toEqual([]);
  });
  it('lists friends out of games, paused keys, old reviews and failures', () => {
    const list = attentionList({
      ...quietDay,
      links: [
        {
          id: 'ray',
          label: 'Uncle Ray',
          status: 'used-up',
          spentUsd: 3.1,
          limitUsd: 3,
        } as FriendLink,
      ],
      pausedKeys: ['Team key'],
      failedBy: ['Mom', 'Mom', 'Kiosk a'],
      review: [{ id: 'bcd2345', title: 'Moon Race' }],
    });
    expect(list.map((item) => item.key)).toEqual([
      'paused-key',
      'review-bcd2345',
      'link-ray',
      'failed',
    ]);
    expect(list.at(-1)).toMatchObject({
      title: '3 games didn’t finish this week',
      detail: 'Mom and Kiosk a',
    });
  });
});

it('tells how recently a kiosk was seen', () => {
  expect(kioskHealth(before(0.5), now)).toBe('seen');
  expect(kioskHealth(before(1), now)).toBe('aging');
  expect(kioskHealth(before(7), now)).toBe('quiet');
  expect(kioskHealth(null, now)).toBe('quiet');
});

it('separates a game that was taken down from one that failed or is still being made', () => {
  const state = (status: string, moderation: string, job_status?: string, waiting = false) =>
    adminGameState({ status, moderation, job_status, waiting });
  expect(state('ready', 'approved', 'done')).toBe('ready');
  expect(state('ready', 'rejected', 'done')).toBe('removed');
  expect(state('failed', 'rejected', 'failed')).toBe('failed');
  expect(state('failed', 'approved')).toBe('failed');
  expect(state('generating', 'approved')).toBe('making');
  expect(state('queued', 'pending', 'review')).toBe('review');
  expect(state('queued', 'pending', 'queued', true)).toBe('review');
});

it('writes times in words and never in the future', () => {
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  expect([null, at(-5), at(1), at(59), at(60), at(1440), at(2880)].map((t) => ago(t, now))).toEqual(
    ['Never', 'Just now', '1 min ago', '59 min ago', '1 hour ago', '1 day ago', '2 days ago'],
  );
  expect([at(0), at(36), at(1380), at(4320)].map((t) => age(t, now))).toEqual([
    '1m',
    '36m',
    '23h',
    '3d',
  ]);
});

it('says when the website’s day starts again, summer and winter', () => {
  expect(dayResets(new Date('2026-12-27T20:00:00Z'))).toBe('4 PM');
  expect(dayResets(new Date('2026-07-27T20:00:00Z'))).toBe('5 PM');
});

it('keeps addresses on Play short', () => {
  expect(playHref({ q: '', type: '', sort: 'recent' })).toBe('/play');
  expect(playHref({ q: 'moon race', type: 'racing', sort: 'likes', page: 2 })).toBe(
    '/play?q=moon+race&type=racing&sort=likes&page=2',
  );
});
