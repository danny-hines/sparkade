import { requireAdminIdentity } from './admin-auth';

/** Separate billing gate for future scoped admins. Today there is one admin;
 * mutations additionally check kiosk/credential ownership. */
export async function requireKioskBillingAdmin() {
  return requireAdminIdentity();
}
