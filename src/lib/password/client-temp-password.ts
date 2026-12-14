import 'server-only';
import { clientTempPasswordSecret } from '@/lib/secrets/app-secrets';
import { SHARED_TEMP_PASSWORD } from './temp-password';

/**
 * Client logins (Dec 2026). Every new client gets one shared temporary password and must change
 * it at first sign-in (`must_change_password`). The value lives in Secrets Manager, in the secret
 * that CLIENT_TEMP_PASSWORD_SECRET_ID names (CLIENT_TEMP_PASSWORD in local dev).
 *
 * Until that secret is set, or while it cannot be read, the app falls back to the shared temporary
 * password the admin screens already use (`SHARED_TEMP_PASSWORD`), so a new client can always sign
 * in. Nothing here logs the value.
 */
export async function clientTempPassword(): Promise<string> {
  if (!clientTempPasswordSecret.configured()) return SHARED_TEMP_PASSWORD;
  try {
    const value = await clientTempPasswordSecret.get();
    if (value && value.length >= 8 && value.length <= 128) return value;
    console.warn('[client-temp-password] the secret has no usable value; using the shared default');
  } catch {
    console.warn('[client-temp-password] the secret could not be read; using the shared default');
  }
  return SHARED_TEMP_PASSWORD;
}

/**
 * The password a new client login gets. A blank one, or the shared default that the Create
 * project form prefills, becomes the client temporary password; a password staff typed on
 * purpose is kept. Calling it twice gives the same answer.
 */
export async function clientPasswordFor(given: string | undefined | null): Promise<string> {
  const typed = given ?? '';
  if (!typed.trim() || typed === SHARED_TEMP_PASSWORD) return clientTempPassword();
  return typed;
}
