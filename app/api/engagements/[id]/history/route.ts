import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import {
  ComplianceHistoryError,
  addComplianceHistory,
  listComplianceHistory,
  removeComplianceHistory,
} from '@/db/repositories/compliance-history';

type RouteContext = { params: Promise<{ id: string }> };

const STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

/** Repository errors to HTTP statuses. A history error carries its own status and message. */
function errorResponse(err: unknown, fallback: string) {
  if (err instanceof ComplianceHistoryError) return NextResponse.json({ error: err.message }, { status: err.status });
  const message = publicErrorMessage(err, fallback);
  const status = message === 'not_found' ? 404 : message === 'not_permitted' ? 403 : 400;
  return NextResponse.json({ error: message }, { status });
}

/**
 * GET /api/engagements/:id/history: the project's filings done before go-live, its go-live day and
 * the filings a person can pick. Staff who reach the project.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  const state = await listComplianceHistory(guard.ctx, id);
  if (!state) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json(state);
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date');

const postSchema = z.object({
  obligationId: z.string().trim().min(1).max(80),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'invalid_month'),
  filedOn: day.nullable().optional(),
  reference: z.string().trim().max(120).nullable().optional(),
  proofUrl: z.string().trim().max(2000).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

/**
 * POST /api/engagements/:id/history: records one filing done before go-live. Staff who reach the
 * project. It is a record only: no calendar row, task, reminder or message comes from it.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, postSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    const row = await addComplianceHistory(guard.ctx, id, body.data);
    await recordAuditEvent(guard.ctx, {
      engagementId: id,
      action: 'onboarding.history.added',
      summary: `Recorded ${row.particular} for ${row.periodLabel} as filed before go-live.`,
      metadata: { historyId: row.id, obligationId: row.obligationId, periodLabel: row.periodLabel },
    });
    return NextResponse.json({ row }, { status: 201 });
  } catch (err) {
    return errorResponse(err, 'Could not record the filing.');
  }
}

const deleteSchema = z.object({ historyId: z.string().uuid() });

/** DELETE /api/engagements/:id/history: removes one history row. Admins and managers only. */
export async function DELETE(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, deleteSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    const row = await removeComplianceHistory(guard.ctx, id, body.data.historyId);
    await recordAuditEvent(guard.ctx, {
      engagementId: id,
      action: 'onboarding.history.removed',
      summary: `Removed ${row.particular} for ${row.periodLabel} from the filings before go-live.`,
      metadata: { historyId: row.id, obligationId: row.obligationId, periodLabel: row.periodLabel },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, 'Could not remove the filing.');
  }
}
