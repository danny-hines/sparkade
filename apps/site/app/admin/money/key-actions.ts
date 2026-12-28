'use server';

import { revalidatePath } from 'next/cache';
import { requireKioskBillingAdmin } from '@/lib/kiosk-billing-access';
import { KioskBillingError } from '@/lib/kiosk-meta-secret';
import { setMetaKeyLimits } from '@/lib/kiosk-meta-spend';
import { disableKioskMetaCredential, saveKioskMetaCredential } from '@/lib/kiosk-meta-credentials';
import { done, problem, text, type AdminResult } from '../result';

async function change(
  work: (actorUserId: string) => Promise<void>,
  success: string,
): Promise<AdminResult> {
  const admin = await requireKioskBillingAdmin();
  try {
    await work(admin.userId);
  } catch (error) {
    // Never log submitted secrets, database errors, or arbitrary exception text.
    return problem(
      error instanceof KioskBillingError ? error.message : 'Could not change that key. Try again.',
    );
  }
  revalidatePath('/admin', 'layout');
  return done(success);
}

export async function saveMetaKeyAction(form: FormData): Promise<AdminResult> {
  const credentialId = text(form, 'credentialId') || undefined;
  return change(
    (actorUserId) =>
      saveKioskMetaCredential({
        actorUserId,
        credentialId,
        label: text(form, 'label'),
        apiKey: text(form, 'apiKey'),
      }),
    credentialId
      ? 'Key replaced. Kiosks using it switch on their next request.'
      : 'Key saved. Choose it on a kiosk’s page to use it.',
  );
}

export async function disableMetaKeyAction(form: FormData): Promise<AdminResult> {
  return change(
    (actorUserId) => disableKioskMetaCredential(actorUserId, text(form, 'credentialId')),
    'Key turned off.',
  );
}

export async function setMetaLimitsAction(form: FormData): Promise<AdminResult> {
  return change(
    (actorUserId) =>
      setMetaKeyLimits(actorUserId, text(form, 'keyId'), {
        dailyUsd: text(form, 'dailyUsd'),
        weeklyUsd: text(form, 'weeklyUsd'),
        concurrency: text(form, 'concurrency'),
      }),
    'Key limits saved. Anything waiting tries again by itself.',
  );
}
