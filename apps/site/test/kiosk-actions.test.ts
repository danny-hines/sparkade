import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_KIOSK_DISPLAY_COPY } from '@sparkade/shared';

vi.mock('../lib/admin-auth', () => ({ requireAdminIdentity: vi.fn() }));
vi.mock('../lib/kiosk-billing-access', () => ({ requireKioskBillingAdmin: vi.fn() }));
vi.mock('../lib/kiosk-meta-credentials', () => ({
  listKioskMetaAssignments: vi.fn(),
  assignKioskMetaCredential: vi.fn(),
  clearKioskMetaCredential: vi.fn(),
}));
vi.mock('../lib/kiosks', () => ({
  normalizeKioskName: (value: string) => value.trim() || null,
  updateManagedKiosk: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
import { requireAdminIdentity } from '../lib/admin-auth';
import { requireKioskBillingAdmin } from '../lib/kiosk-billing-access';
import * as keys from '../lib/kiosk-meta-credentials';
import { KioskBillingError } from '../lib/kiosk-meta-secret';
import { updateManagedKiosk } from '../lib/kiosks';
import { saveKioskAction } from '../app/admin/kiosks/actions';

function form(extra: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    kioskId: 'kiosk-1',
    name: 'Lobby',
    title: 'Event Arcade',
    tagline: 'Welcome!',
    credentialId: '',
    // The action must take ownership from the signed-in identity, never this value.
    ownerUserId: 'someone-else',
    ...extra,
  }))
    data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAdminIdentity).mockResolvedValue({ userId: 'admin-1' });
  vi.mocked(requireKioskBillingAdmin).mockResolvedValue({ userId: 'admin-1' });
  vi.mocked(keys.listKioskMetaAssignments).mockResolvedValue({ 'kiosk-2': 'key-2' });
  vi.mocked(updateManagedKiosk).mockResolvedValue(true);
});

it('saves everything on the page together, for the signed-in owner', async () => {
  expect(await saveKioskAction(form({ listed: 'on' }))).toMatchObject({ ok: true });
  expect(updateManagedKiosk).toHaveBeenCalledWith({
    kioskId: 'kiosk-1',
    ownerUserId: 'admin-1',
    name: 'Lobby',
    defaultFeedVisibility: 'listed',
    displayCopy: { title: 'Event Arcade', tagline: 'Welcome!' },
  });
  await saveKioskAction(form());
  expect(updateManagedKiosk).toHaveBeenLastCalledWith(
    expect.objectContaining({ defaultFeedVisibility: 'unlisted' }),
  );
});

it('rejects unauthenticated and invalid changes before saving any of them', async () => {
  expect(await saveKioskAction(form({ title: 'x'.repeat(41) }))).toMatchObject({ ok: false });
  expect(await saveKioskAction(form({ name: ' ' }))).toMatchObject({ ok: false });
  vi.mocked(requireAdminIdentity).mockRejectedValue(new Error('Sign in required'));
  await expect(saveKioskAction(form({ credentialId: 'key-1' }))).rejects.toThrow(
    'Sign in required',
  );
  expect(updateManagedKiosk).not.toHaveBeenCalled();
  expect(keys.assignKioskMetaCredential).not.toHaveBeenCalled();
});

it('goes back to the usual words when they are left empty, and reports a kiosk it can’t save', async () => {
  expect(await saveKioskAction(form({ title: '', tagline: '' }))).toMatchObject({ ok: true });
  expect(updateManagedKiosk).toHaveBeenCalledWith(
    expect.objectContaining({ displayCopy: DEFAULT_KIOSK_DISPLAY_COPY }),
  );
  vi.mocked(updateManagedKiosk).mockResolvedValue(false);
  expect(await saveKioskAction(form())).toMatchObject({ ok: false });
});

it('changes who pays only when a different key is chosen', async () => {
  await saveKioskAction(form());
  await saveKioskAction(form({ kioskId: 'kiosk-2', credentialId: 'key-2' }));
  expect(requireKioskBillingAdmin).not.toHaveBeenCalled();
  await saveKioskAction(form({ credentialId: 'key-1' }));
  expect(keys.assignKioskMetaCredential).toHaveBeenCalledWith('admin-1', 'kiosk-1', 'key-1');
  await saveKioskAction(form({ kioskId: 'kiosk-2', credentialId: '' }));
  expect(keys.clearKioskMetaCredential).toHaveBeenCalledWith('admin-1', 'kiosk-2');
});

it('saves nothing else when the key can’t change, and says why without private details', async () => {
  vi.mocked(updateManagedKiosk).mockClear();
  vi.mocked(keys.assignKioskMetaCredential).mockRejectedValue(
    new KioskBillingError('That key is unavailable.'),
  );
  expect(await saveKioskAction(form({ credentialId: 'key-1' }))).toEqual({
    ok: false,
    message: 'That key is unavailable.',
  });
  vi.mocked(keys.assignKioskMetaCredential).mockRejectedValue(new Error('connection details'));
  const failure = await saveKioskAction(form({ credentialId: 'key-1' }));
  expect(failure.ok).toBe(false);
  expect(failure.message).not.toContain('connection details');
  expect(updateManagedKiosk).not.toHaveBeenCalled();
});
