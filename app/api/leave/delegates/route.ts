import { NextResponse } from 'next/server';
import { requireStaff } from '@/auth/guards';
import { listDelegateOptions, StaffLeaveError } from '@/db/repositories/staff-leave';

/** GET /api/leave/delegates?profileId= — the people who can cover for this person (same role). */
export async function GET(request: Request) {
  const auth = await requireStaff();
  if (auth.ok === false) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  try {
    const profileId = new URL(request.url).searchParams.get('profileId');
    return NextResponse.json({ ok: true, delegates: await listDelegateOptions(auth.ctx, profileId) });
  } catch (err) {
    if (err instanceof StaffLeaveError) return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    console.error('[api/leave/delegates]', err);
    return NextResponse.json({ ok: false, error: 'delegates_failed' }, { status: 500 });
  }
}
