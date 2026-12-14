import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { publicErrorMessage } from '@/lib/api-error';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { buildOnboardingCalendar } from '@/db/repositories/engagement-onboarding';

type RouteContext = { params: Promise<{ id: string }> };

const STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

/**
 * POST /api/engagements/:id/onboarding/build-calendar: builds the project's compliance calendar
 * now, inside the request (production has no Inngest keys), from its track-from month, and returns
 * the periods per obligation. It writes calendar periods only; it sends no messages.
 */
export async function POST(_request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  try {
    const result = await buildOnboardingCalendar(guard.ctx, id);
    const periods = result.counts.reduce((n, c) => n + c.total, 0);
    await recordAuditEvent(guard.ctx, {
      engagementId: result.onboarding.engagementId,
      action: 'onboarding.calendar',
      summary: `Built the compliance calendar: ${periods} periods across ${result.counts.length} compliances`,
      metadata: { periods, obligations: result.counts.length },
    });
    return NextResponse.json({ onboarding: result.onboarding, calendar: result.counts });
  } catch (err) {
    const message = publicErrorMessage(err, 'calendar_build_failed');
    const status = message === 'not_found' ? 404 : message === 'not_permitted' ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
