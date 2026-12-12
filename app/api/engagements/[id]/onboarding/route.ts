import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { heldRegistrationSchema, isoDateSchema, startPointSchema, trackFromSchema } from '@/lib/api/schemas';
import { publicErrorMessage } from '@/lib/api-error';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { applyRegistrationsHeldProfile } from '@/db/repositories/engagement-obligations';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import {
  applyOnboardingStart,
  getOnboarding,
  markOnboardingLive,
  markOnboardingStep,
  onboardingCalendarCounts,
  setEvidenceRoot,
} from '@/db/repositories/engagement-onboarding';

type RouteContext = { params: Promise<{ id: string }> };

const STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

/** Repository errors to HTTP statuses. */
function onboardingErrorResponse(err: unknown, fallback: string) {
  const message = publicErrorMessage(err, fallback);
  const status = message === 'not_found' ? 404 : message === 'not_permitted' ? 403 : 400;
  return NextResponse.json({ error: message }, { status });
}

/**
 * GET /api/engagements/:id/onboarding: the project's onboarding (start point, dates, registrations
 * held, step status) and its calendar's periods per obligation. Staff who reach the project only;
 * `onboarding` is null when onboarding has not started for it.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  const state = await getOnboarding(guard.ctx, id);
  if (!state) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const calendar = (await onboardingCalendarCounts(guard.ctx, id)) ?? [];
  return NextResponse.json({ onboarding: state, calendar });
}

const stepKeySchema = z.enum(['start', 'registrations', 'profile', 'calendar', 'import', 'history', 'evidence']);

const putSchema = z.discriminatedUnion('action', [
  z.object({
    /** Apply a start point (and the registrations held, when given). Starts onboarding if needed. */
    action: z.literal('start'),
    startPoint: startPointSchema,
    incorporationDate: isoDateSchema.optional(),
    trackFrom: trackFromSchema.optional(),
    registrations: z.array(heldRegistrationSchema).max(8).optional(),
    cin: z.string().trim().toUpperCase().regex(/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/, 'invalid_cin').optional(),
    pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'invalid_pan').optional(),
  }),
  z.object({
    /** Mark one step done, skipped or back to do. Mark live has its own action. */
    action: z.literal('step'),
    key: stepKeySchema,
    status: z.enum(['todo', 'done', 'skipped']),
    note: z.string().trim().max(500).optional(),
  }),
  z.object({
    /** The SharePoint folder the evidence crawl reads; null clears it. */
    action: z.literal('evidenceRoot'),
    root: z
      .object({ driveId: z.string().trim().min(1).max(200), itemId: z.string().trim().min(1).max(200), path: z.string().trim().max(1000).nullable() })
      .nullable(),
  }),
  z.object({ action: z.literal('live') }),
]);

/** PUT /api/engagements/:id/onboarding: one change to the project's onboarding (see `putSchema`). */
export async function PUT(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, putSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  const data = body.data;
  try {
    let state;
    let summary: string;
    switch (data.action) {
      case 'start': {
        const { action: _action, ...input } = data;
        state = await applyOnboardingStart(guard.ctx, id, input);
        summary = `Onboarding start set to ${input.startPoint}`;
        // The compliance profile follows the registrations held: for a Compliances start, the filings
        // of a registration the client does not hold are excluded (client onboarding M2). The start
        // already asked for a rebuild, so the calendar is rebuilt again only when the profile changed.
        const profile = await applyRegistrationsHeldProfile(guard.ctx, id, {
          startPoint: state.startPoint,
          held: (state.registrations ?? []).map((r) => r.kind),
        });
        if (profile.changed) {
          const { requestComplianceRegenerate } = await import('@/lib/compliance/regenerate-event');
          await requestComplianceRegenerate(engagementDbId(state.engagementId));
          summary += `; compliance profile from the registrations held: ${profile.written} set, ${profile.removed} removed`;
        }
        break;
      }
      case 'step':
        state = await markOnboardingStep(guard.ctx, id, data.key, data.status, data.note);
        summary = `Onboarding step ${data.key} marked ${data.status}`;
        break;
      case 'evidenceRoot':
        state = await setEvidenceRoot(guard.ctx, id, data.root);
        summary = data.root ? 'Onboarding evidence folder set' : 'Onboarding evidence folder cleared';
        break;
      case 'live':
        state = await markOnboardingLive(guard.ctx, id);
        summary = 'Project marked live after onboarding';
        break;
    }
    await recordAuditEvent(guard.ctx, {
      engagementId: state.engagementId,
      action: `onboarding.${data.action}`,
      summary,
      metadata: data.action === 'step' ? { key: data.key, status: data.status } : data.action === 'start' ? { startPoint: data.startPoint } : {},
    });
    return NextResponse.json({ onboarding: state });
  } catch (err) {
    return onboardingErrorResponse(err, 'onboarding_update_failed');
  }
}
