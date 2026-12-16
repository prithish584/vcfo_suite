import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { copyScopeFrom, getClientScope, scopeRequestRecipients, setScopeItems } from '@/db/repositories/client-scope';
import { getEngagementObligations, removeEngagementObligations, upsertEngagementObligations } from '@/db/repositories/engagement-obligations';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { requestComplianceRegenerate } from '@/lib/compliance/regenerate-event';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';

type RouteContext = { params: Promise<{ id: string }> };

const STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

function errorResponse(err: unknown, fallback: string) {
  const message = publicErrorMessage(err, fallback);
  const status = message === 'not_found' ? 404 : message === 'not_permitted' ? 403 : 400;
  return NextResponse.json({ error: message }, { status });
}

/**
 * GET /api/engagements/:id/scope: the client's Scope tab (registrations, post-incorporation steps, compliances and services,
 * with what is off, the questionnaire's suggestions and the history). Staff who reach the project.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  const state = await getClientScope(guard.ctx, id);
  if (!state) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json(state);
}

/** How the history names each kind of item. */
const KIND_WORD = { registration: 'Registration', step: 'Post-incorporation step', service: 'Service' } as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date');
const note = z.string().trim().max(500).nullable().optional();

const putSchema = z.discriminatedUnion('action', [
  /** Switch registrations, post-incorporation steps or services. Turning a registration off may stop the filings it starts. */
  z.object({
    action: z.literal('set'),
    kind: z.enum(['registration', 'step', 'service']),
    items: z
      .array(z.object({ id: z.string().trim().min(1).max(80), on: z.boolean(), note, from: isoDate.nullable().optional() }))
      .min(1)
      .max(40),
    /** Filings to stop with the registration (the popup's ticks). */
    stopFilings: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  }),
  /** Switch one compliance on or off; off may start from a date. */
  z.object({
    action: z.literal('compliance'),
    obligationId: z.string().trim().min(1).max(80),
    on: z.boolean(),
    note,
    from: isoDate.nullable().optional(),
  }),
  /** Copy another client's registration, post-incorporation step and service switches onto this one. */
  z.object({ action: z.literal('copy'), fromEngagementId: z.string().trim().min(1).max(80) }),
  /** A project lead asks the managers for a change. */
  z.object({ action: z.literal('request'), text: z.string().trim().min(3).max(500) }),
]);

/**
 * PUT /api/engagements/:id/scope: one change on the Scope tab. Admins and managers switch items;
 * a project lead may only send a request. A change to compliances rebuilds the calendar, which keeps
 * filed periods and periods with work on them. Every change is written to the audit log.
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
        const { changed } = await setScopeItems(guard.ctx, id, data.kind, data.items);
        const stop = data.kind === 'registration' ? [...new Set(data.stopFilings ?? [])] : [];
        const off = data.items.filter((i) => !i.on);
        if (stop.length) {
          const from = off.find((i) => i.from)?.from ?? undefined;
          await upsertEngagementObligations(
            guard.ctx,
            id,
            stop.map((obligationId) => ({
              obligationId,
              mode: 'exclude' as const,
              params: from ? { from } : {},
              note: off[0]?.note ?? 'Stopped with its registration on the Scope tab.',
            })),
            'profile',
          );
          await requestComplianceRegenerate(engagementDbId(id));
        }
        if (changed.length || stop.length) {
          const word = (on: boolean) => (on ? 'on' : 'off');
          await recordAuditEvent(guard.ctx, {
            engagementId: id,
            action: 'scope.set',
            summary: [
              `${KIND_WORD[data.kind]}: ${data.items.map((i) => `${i.id} ${word(i.on)}`).join(', ')}`,
              off[0]?.note ? `Reason: ${off[0].note}` : '',
              stop.length ? `Filings stopped: ${stop.join(', ')}` : '',
            ]
              .filter(Boolean)
              .join('. ')
              .slice(0, 500),
            metadata: { kind: data.kind, items: data.items, stopFilings: stop },
          });
        }
        break;
      }
      case 'compliance': {
        const before = await getEngagementObligations(guard.ctx, id);
        if (!before) return NextResponse.json({ error: 'not_found' }, { status: 404 });
        if (!before.canEdit) return NextResponse.json({ error: 'not_permitted' }, { status: 403 });
        const row = before.view.find((r) => r.obligationId === data.obligationId);
        if (!row) return NextResponse.json({ error: 'unknown_obligation' }, { status: 400 });
        if (data.on && row.defaultOn) {
          if (row.mode) await removeEngagementObligations(guard.ctx, id, [data.obligationId]);
        } else {
          await upsertEngagementObligations(
            guard.ctx,
            id,
            [
              {
                obligationId: data.obligationId,
                mode: data.on ? 'include' : 'exclude',
                params: data.on ? undefined : data.from ? { from: data.from } : {},
                note: data.note ?? null,
              },
            ],
            'profile',
          );
        }
        await requestComplianceRegenerate(engagementDbId(id));
        await recordAuditEvent(guard.ctx, {
          engagementId: id,
          action: 'obligations.set',
          summary: [
            `Compliance: ${row.particular} ${data.on ? 'on' : 'off'}${!data.on && data.from ? ` from ${data.from}` : ''}`,
            data.note ? `Reason: ${data.note}` : '',
          ]
            .filter(Boolean)
            .join('. ')
            .slice(0, 500),
          metadata: { obligationId: data.obligationId, on: data.on, from: data.from ?? null, scopeTab: true },
        });
        break;
      }
      case 'copy': {
        const copied = await copyScopeFrom(guard.ctx, id, data.fromEngagementId);
        if (copied.registrations.length || copied.steps.length || copied.services.length) {
          await recordAuditEvent(guard.ctx, {
            engagementId: id,
            action: 'scope.set',
            summary: `Copied the scope of ${copied.sourceName}: ${[...copied.registrations, ...copied.steps, ...copied.services].join(', ')}`.slice(0, 500),
            metadata: { copiedFrom: data.fromEngagementId, registrations: copied.registrations, steps: copied.steps, services: copied.services },
          });
        }
        break;
      }
      case 'request': {
        const state = await getClientScope(guard.ctx, id);
        if (!state) return NextResponse.json({ error: 'not_found' }, { status: 404 });
        if (!state.canRequest) return NextResponse.json({ error: 'not_permitted' }, { status: 403 });
        const target = await scopeRequestRecipients(guard.ctx, id);
        if (target?.recipients.length) {
          await createNotificationsForUsers(
            target.recipients.map(({ userId, href }) => ({
              userId,
              kind: 'scope.request' as const,
              title: `${target.companyName}: scope change asked`,
              body: data.text,
              engagementId: target.engagementId,
              companyName: target.companyName,
              href,
              actorId: guard.ctx.userId,
              actorName: guard.ctx.name ?? undefined,
            })),
          );
        }
        await recordAuditEvent(guard.ctx, {
          engagementId: id,
          action: 'scope.request',
          summary: `Asked for a scope change: ${data.text}`.slice(0, 500),
          metadata: { notified: target?.recipients.length ?? 0 },
        });
        return NextResponse.json({ ok: true, notified: target?.recipients.length ?? 0 });
      }
    }
    const state = await getClientScope(guard.ctx, id);
    return NextResponse.json(state);
  } catch (err) {
    return errorResponse(err, 'scope_update_failed');
  }
}
