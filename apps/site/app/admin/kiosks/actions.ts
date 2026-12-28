'use server';

import { revalidatePath } from 'next/cache';
import {
  KIOSK_TAGLINE_MAX_LENGTH,
  KIOSK_TITLE_MAX_LENGTH,
  parseKioskDisplayCopy,
} from '@sparkade/shared';
import { requireAdminIdentity } from '@/lib/admin-auth';
import { requireKioskBillingAdmin } from '@/lib/kiosk-billing-access';
import {
  assignKioskMetaCredential,
  clearKioskMetaCredential,
  listKioskMetaAssignments,
} from '@/lib/kiosk-meta-credentials';
import { KioskBillingError } from '@/lib/kiosk-meta-secret';
import {
  claimKioskPairing,
  isFeedVisibility,
  normalizeKioskName,
  PairingCodeError,
  revokeManagedKiosk,
  updateManagedKiosk,
} from '@/lib/kiosks';
import { done, problem, shortId, text, type AdminResult } from '../result';

const visibilityOf = (form: FormData) => (form.get('listed') === 'on' ? 'listed' : 'unlisted');

export async function pairKioskAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  try {
    const visibility = visibilityOf(form);
    if (!isFeedVisibility(visibility)) return problem('Choose where new games appear.');
    const kiosk = await claimKioskPairing({
      code: text(form, 'code'),
      name: text(form, 'name'),
      ownerUserId: admin.userId,
      defaultFeedVisibility: visibility,
    });
    revalidatePath('/admin', 'layout');
    return done(`${kiosk.name} is paired.`, `/admin/kiosks/${kiosk.id}`);
  } catch (error) {
    return problem(
      error instanceof PairingCodeError ? error.message : 'Could not pair that kiosk.',
    );
  }
}

/** Everything on a kiosk's page, saved together. */
export async function saveKioskAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  const kioskId = shortId(form, 'kioskId'),
    name = normalizeKioskName(text(form, 'name'));
  const displayCopy = parseKioskDisplayCopy({
    title: form.get('title'),
    tagline: form.get('tagline'),
  });
  if (!name) return problem('Give the kiosk a name of up to 80 characters.');
  if (!displayCopy)
    return problem(
      `Use up to ${KIOSK_TITLE_MAX_LENGTH} characters for the title and ${KIOSK_TAGLINE_MAX_LENGTH} for the tagline.`,
    );
  try {
    // The key goes first: if it can't change, nothing else does either.
    const wanted = shortId(form, 'credentialId'),
      current = (await listKioskMetaAssignments(admin.userId))[kioskId] ?? '';
    if (wanted !== current) {
      const billing = await requireKioskBillingAdmin();
      if (wanted) await assignKioskMetaCredential(billing.userId, kioskId, wanted);
      else await clearKioskMetaCredential(billing.userId, kioskId);
    }
    const saved = await updateManagedKiosk({
      kioskId,
      ownerUserId: admin.userId,
      name,
      defaultFeedVisibility: visibilityOf(form),
      displayCopy,
    });
    if (!saved) return problem('Could not save that kiosk. It may have been disconnected.');
  } catch (error) {
    // Never log database errors or submitted text here: billing changes run through it.
    return problem(
      error instanceof KioskBillingError ? error.message : 'Could not save that kiosk.',
    );
  }
  revalidatePath('/admin', 'layout');
  revalidatePath('/play');
  return done('Saved. The kiosk picks it up the next time it checks in.');
}

export async function disconnectKioskAction(form: FormData): Promise<AdminResult> {
  const admin = await requireAdminIdentity();
  if (!(await revokeManagedKiosk(shortId(form, 'kioskId'), admin.userId)))
    return problem('Could not disconnect that kiosk.');
  revalidatePath('/admin', 'layout');
  return done('Kiosk disconnected.', '/admin/kiosks');
}
