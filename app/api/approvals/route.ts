import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { ApprovalsInboxForbiddenError, listApprovalsInbox } from '@/db/repositories/approvals-inbox';

/**
 * GET /api/approvals — everything waiting for the signed-in person (Phase 4 item 4): Ask review
 * cards, step approvals, OTP requests and certifier checks, merged and sorted. Staff and clients;
 * the repository decides what each role sees. "Before I fill" lists are added by the page from the
 * browser's own storage.
 */
export async function GET() {
  const guard = await requireAnyRole('super_admin', 'admin', 'manager', 'intern', 'client');
  if (guard.ok === false) return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status });
  try {
    return NextResponse.json({ ok: true, items: await listApprovalsInbox(guard.ctx) });
  } catch (error) {
    if (error instanceof ApprovalsInboxForbiddenError) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
    console.error('[approvals] inbox failed', error);
    return NextResponse.json({ ok: false, error: 'server_error' }, { status: 500 });
  }
}
