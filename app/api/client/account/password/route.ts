import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { updateOwnPassword } from '@/db/repositories/profiles';
import { getOwnPasswordChangedAt, stampOwnPasswordChanged } from '@/db/repositories/notification-prefs';
import { parseJsonBody } from '@/lib/api/parse-body';
import { MAX_PASSWORD_LENGTH, ownPasswordFailure } from '@/lib/password/policy';

/** GET /api/client/account/password — { changedAt } for the "changed 2 Sep" caption. */
export async function GET() {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  return NextResponse.json({ changedAt: await getOwnPasswordChangedAt(guard.ctx) });
}

const bodySchema = z.object({
  currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  newPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

/** POST /api/client/account/password — same as /api/account/password, plus the change date. */
export async function POST(request: Request) {
  const guard = noDemo(await requireAuth());
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  const result = await updateOwnPassword(guard.ctx, body.data.currentPassword, body.data.newPassword);
  // The repository applies the new-password rules (audit I-058) and answers with a code.
  if (result !== 'ok') {
    const failure = ownPasswordFailure(result);
    return NextResponse.json({ ok: false, error: failure.error, message: failure.message }, { status: failure.status });
  }
  const changedAt = await stampOwnPasswordChanged(guard.ctx);
  return NextResponse.json({ ok: true, changedAt });
}
