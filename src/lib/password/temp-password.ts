import 'server-only';
import { basicPasswordProblem, type NewPasswordProblem } from './policy';

/**
 * Server only (audit I-058, M2). The shared temporary password and the full new-password check.
 * The change-password page must not ship this value to every browser, so it lives here.
 *
 * The admin screens that prefill the temporary password keep their own copy:
 * `TEMP_PASSWORD` in `src/views/admin/firm-people/types.ts`, and `DEFAULT_CLIENT_TEMP_PASSWORD`
 * in `src/lib/api/schemas.ts` and `src/components/admin/create-project-form-utils.ts`.
 * `temp-password.test.ts` checks that all copies match. Migration 0082 also names the value.
 */
export const SHARED_TEMP_PASSWORD = 'SBC@2026';

/**
 * Why `next` cannot be the new password, or null when it is fine. `otherTemps` are more
 * temporary passwords to refuse, such as the client one from Secrets Manager
 * (`clientTempPassword` in ./client-temp-password).
 */
export function newPasswordProblem(current: string, next: string, otherTemps: readonly string[] = []): NewPasswordProblem | null {
  const basic = basicPasswordProblem(current, next);
  if (basic) return basic;
  const candidate = next.trim().toLowerCase();
  for (const temp of [SHARED_TEMP_PASSWORD, ...otherTemps]) {
    if (temp && candidate === temp.trim().toLowerCase()) return 'password_is_temporary';
  }
  return null;
}
