import { NextResponse } from 'next/server';
import { requireStaff } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { cancelLeave, getLeave, setLeave, StaffLeaveError } from '@/db/repositories/staff-leave';
import { queueLeaveNotice } from '@/lib/approvals/leave-notice';

/**
 * Delegate on leave (owner answer Q6). A staff person reads, sets and cancels their own leave; a
 * firm-wide admin passes `profileId` to do it for someone else (the repository checks both).
 *
 *   GET    /api/leave?profileId=   — the current or next leave, or null
 *   PUT    /api/leave              — { profileId?, delegateId, startsOn, endsOn, note? }
 *   DELETE /api/leave?profileId=   — cancel it; routing returns at once
 */

function fail(err: unknown, code: string) {
  if (err instanceof StaffLeaveError) return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
  console.error(`[api/leave] ${code}`, err);
  return NextResponse.json({ ok: false, error: code }, { status: 500 });
}

function profileIdOf(request: Request): string | null {
  return new URL(request.url).searchParams.get('profileId');
}

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (auth.ok === false) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ ok: true, leave: await getLeave(auth.ctx, profileIdOf(request)) });
  } catch (err) {
    return fail(err, 'leave_read_failed');
  }
}

export async function PUT(request: Request) {
  const auth = noDemo(await requireStaff());
  if (auth.ok === false) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }
  const str = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : '');
  try {
    const saved = await setLeave(auth.ctx, {
      profileId: str('profileId') || null,
      delegateId: str('delegateId'),
      startsOn: str('startsOn'),
      endsOn: str('endsOn'),
      note: str('note') || null,
    });
    await queueLeaveNotice({ leaveId: saved.leave.id });
    return NextResponse.json({ ok: true, leave: saved.leave });
  } catch (err) {
    return fail(err, 'leave_save_failed');
  }
}

export async function DELETE(request: Request) {
  const auth = noDemo(await requireStaff());
  if (auth.ok === false) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ ok: true, cancelled: await cancelLeave(auth.ctx, profileIdOf(request)) });
  } catch (err) {
    return fail(err, 'leave_cancel_failed');
  }
}
