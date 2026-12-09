import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { getOnboarding } from '@/db/repositories/engagement-onboarding';
import {
  applyRegistrationsHeldProfile,
  getEngagementObligations,
  removeEngagementObligations,
  upsertEngagementObligations,
} from '@/db/repositories/engagement-obligations';

type RouteContext = { params: Promise<{ id: string }> };

const STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

/** Repository errors to HTTP statuses. */
function errorResponse(err: unknown, fallback: string) {
  const message = publicErrorMessage(err, fallback);
  const status = message === 'not_found' ? 404 : message === 'not_permitted' ? 403 : 400;
  return NextResponse.json({ error: message }, { status });
}

/**
 * GET /api/engagements/:id/obligations: the project's compliance profile (its `engagement_obligations`
 * rows) and the profile page's list, with each obligation's default and result. Staff who reach the
 * project; `canEdit` is true for admins and managers.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  const state = await getEngagementObligations(guard.ctx, id);
  if (!state) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json(state);
}

const paramsSchema = z
  .object({
    dueDay: z.number().int().min(1).max(31).optional(),
    state: z.string().trim().max(60).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date').optional(),
  })
  .strict();

const rowSchema = z.object({
  obligationId: z.string().trim().min(1).max(80),
  mode: z.enum(['include', 'exclude']),
  params: paramsSchema.optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

const putSchema = z.discriminatedUnion('action', [
  /** Switch obligations on or off by hand, with their settings. */
  z.object({ action: z.literal('set'), rows: z.array(rowSchema).min(1).max(80) }),
  /** Remove rows, so those obligations go back to their default. */
  z.object({ action: z.literal('reset'), obligationIds: z.array(z.string().trim().min(1).max(80)).min(1).max(80) }),
  /** Write the rows the registrations held imply (for a project created with its registrations). */
  z.object({ action: z.literal('fromRegistrations') }),
]);

/**
 * PUT /api/engagements/:id/obligations: one change to the project's compliance profile (see
 * `putSchema`). Admins and managers only. It does not rebuild the calendar; the page's "Rebuild
 * calendar" does that through `POST …/onboarding/build-calendar`. It sends no messages.
 */
export async function PUT(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, putSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  const data = body.data;
  try {
    switch (data.action) {
      case 'set': {
        const result = await upsertEngagementObligations(guard.ctx, id, data.rows, 'profile');
        await recordAuditEvent(guard.ctx, {
          engagementId: result.state.engagementId,
          action: 'obligations.set',
          summary: `Compliance profile: ${data.rows.map((r) => `${r.obligationId} ${r.mode}`).join(', ')}`.slice(0, 500),
          metadata: { rows: data.rows.map((r) => ({ obligationId: r.obligationId, mode: r.mode, params: r.params ?? null })) },
        });
        return NextResponse.json({ ...result.state, written: result.written, keptManual: result.keptManual });
      }
      case 'reset': {
        const result = await removeEngagementObligations(guard.ctx, id, data.obligationIds);
        await recordAuditEvent(guard.ctx, {
          engagementId: result.state.engagementId,
          action: 'obligations.reset',
          summary: `Compliance profile reset to default: ${data.obligationIds.join(', ')}`.slice(0, 500),
          metadata: { obligationIds: data.obligationIds },
        });
        return NextResponse.json({ ...result.state, removed: result.removed });
      }
      case 'fromRegistrations': {
        const onboarding = await getOnboarding(guard.ctx, id);
        if (!onboarding) return NextResponse.json({ error: 'not_found' }, { status: 404 });
        // The profile editors only, like the rest of this route.
        const before = await getEngagementObligations(guard.ctx, id);
        if (!before?.canEdit) return NextResponse.json({ error: 'not_permitted' }, { status: 403 });
        const result = await applyRegistrationsHeldProfile(guard.ctx, id, {
          startPoint: onboarding.startPoint,
          held: onboarding.registrations.map((r) => r.kind),
        });
        const state = await getEngagementObligations(guard.ctx, id);
        if (result.changed && state) {
          await recordAuditEvent(guard.ctx, {
            engagementId: state.engagementId,
            action: 'obligations.registrations',
            summary: `Compliance profile from the registrations held: ${result.written} set, ${result.removed} removed`,
            metadata: { written: result.written, removed: result.removed, keptManual: result.keptManual },
          });
        }
        return NextResponse.json({ ...state, written: result.written, removed: result.removed, keptManual: result.keptManual });
      }
    }
  } catch (err) {
    return errorResponse(err, 'obligations_update_failed');
  }
}
