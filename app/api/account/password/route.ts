import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearGuardLookups, requirePasswordChangeAccess } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { updateOwnPassword } from '@/db/repositories/profiles';
import { parseJsonBody } from '@/lib/api/parse-body';
import { MAX_PASSWORD_LENGTH, ownPasswordFailure } from '@/lib/password/policy';
import { newPasswordProblem } from '@/lib/password/temp-password';

const bodySchema = z.object({
  currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  newPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

/**
 * POST /api/account/password — the signed-in person changes their own password.
 *
 * Audit I-058: this is the one API route that a person who must change the password may call
 * (`requirePasswordChangeAccess`). The new password follows `src/lib/password/temp-password.ts`. A
 * change clears `must_change_password`; the page then refreshes the session cookie.
 */
export async function POST(request: Request) {
  const auth = noDemo(await requirePasswordChangeAccess());
  if (auth.ok === false) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) {
    return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  }
  const { currentPassword, newPassword } = body.data;

  const problem = newPasswordProblem(currentPassword, newPassword);
  const result = problem ?? (await updateOwnPassword(auth.ctx, currentPassword, newPassword));
  if (result !== 'ok') {
    const failure = ownPasswordFailure(result);
    return NextResponse.json({ ok: false, error: failure.error, message: failure.message }, { status: failure.status });
  }

  // The next request on this server must read the cleared flag, not the shared lookup.
  clearGuardLookups();
  return NextResponse.json({ ok: true });
}
