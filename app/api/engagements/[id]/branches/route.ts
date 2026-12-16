import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import {
  BranchError,
  createBranch,
  deleteBranch,
  getBranchesPage,
  setBranchRegistration,
  setBranchScope,
  updateBranch,
} from '@/db/repositories/branches';
import { scopeRequestRecipients } from '@/db/repositories/client-scope';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { requestComplianceRegenerate } from '@/lib/compliance/regenerate-event';
import { BRANCH_KINDS, REGISTRATION_ITEMS, REGISTRATION_STATUSES } from '@/lib/branches/types';
import { stateName } from '@/data/state-rules';

type RouteContext = { params: Promise<{ id: string }> };

const STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

function errorResponse(err: unknown, fallback: string) {
  if (err instanceof BranchError) {
    const status = err.code === 'not_found' ? 404 : err.code === 'not_permitted' ? 403 : 400;
    return NextResponse.json({ error: err.message, code: err.code }, { status });
  }
  return NextResponse.json({ error: publicErrorMessage(err, fallback) }, { status: 500 });
}

/**
 * GET /api/engagements/:id/branches: the Branches tab. Every branch with its status, the scope of
 * each extra state and branch, and the registrations held. Staff who reach the client.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  try {
    return NextResponse.json(await getBranchesPage(guard.ctx, id));
  } catch (err) {
    return errorResponse(err, 'branches_read_failed');
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date');
const text = (max: number) => z.string().trim().max(max).nullable().optional();
const count = z.number().int().min(0).max(1_000_000).nullable().optional();

const fields = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(BRANCH_KINDS).optional(),
  stateCode: z.string().trim().length(2),
  city: text(120),
  address: text(300),
  openedOn: isoDate.nullable().optional(),
  closedOn: isoDate.nullable().optional(),
  staffCount: count,
  contractStaffCount: count,
  isHeadOffice: z.boolean().optional(),
  gstin: text(15),
  notes: text(2000),
});

const putSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), branch: fields }),
  z.object({ action: z.literal('update'), branchId: z.string().uuid(), patch: fields.partial() }),
  z.object({ action: z.literal('delete'), branchId: z.string().uuid() }),
  /** Switch a state-wise filing for a state or a branch; null goes back to the default. */
  z.object({
    action: z.literal('scope'),
    scopeKey: z.string().trim().min(4).max(60),
    obligationId: z.string().trim().min(1).max(80),
    mode: z.enum(['include', 'exclude']).nullable(),
    params: z.object({ dueDay: z.number().int().min(1).max(31).optional(), from: isoDate.optional() }).nullable().optional(),
  }),
  z.object({
    action: z.literal('registration'),
    scopeKey: z.string().trim().min(4).max(60),
    item: z.enum(REGISTRATION_ITEMS),
    status: z.enum(REGISTRATION_STATUSES),
    number: text(60),
    registeredOn: isoDate.nullable().optional(),
    note: text(500),
  }),
  /** A project lead asks the managers for a change. */
  z.object({ action: z.literal('request'), text: z.string().trim().min(3).max(500) }),
]);

/**
 * PUT /api/engagements/:id/branches: one change on the Branches tab. Admins and managers add,
 * change, close, reopen and remove branches and set their scope and registrations; a project lead
 * may only send a request. A change that moves filings rebuilds the calendar, which keeps filed
 * periods and periods with work on them. Every change is written to the audit log.
 */
export async function PUT(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, putSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  const data = body.data;
  const ctx = guard.ctx;
  try {
    switch (data.action) {
      case 'create': {
        const made = await createBranch(ctx, id, data.branch);
        await requestComplianceRegenerate(made.engagementDbId);
        await recordAuditEvent(ctx, {
          engagementId: id,
          action: 'branches.create',
          summary: `Added branch ${data.branch.name} in ${stateName(data.branch.stateCode.toUpperCase())}${data.branch.isHeadOffice ? ' as the head office' : ''}`.slice(0, 500),
          metadata: { branchId: made.id, stateCode: data.branch.stateCode.toUpperCase() },
        });
        break;
      }
      case 'update': {
        const { engagementDbId, before } = await updateBranch(ctx, id, data.branchId, data.patch);
        await requestComplianceRegenerate(engagementDbId);
        const p = data.patch;
        const what =
          p.isHeadOffice === true
            ? `Made ${before.name} the head office`
            : p.closedOn
              ? `Closed ${before.name} from ${p.closedOn}`
              : p.closedOn === null && before.closedOn
                ? `Reopened ${before.name}`
                : `Changed ${before.name}: ${Object.keys(p).join(', ')}`;
        await recordAuditEvent(ctx, { engagementId: id, action: 'branches.update', summary: what.slice(0, 500), metadata: { branchId: data.branchId, patch: p } });
        break;
      }
      case 'delete': {
        const { engagementDbId, name } = await deleteBranch(ctx, id, data.branchId);
        await requestComplianceRegenerate(engagementDbId);
        await recordAuditEvent(ctx, { engagementId: id, action: 'branches.delete', summary: `Removed branch ${name}`, metadata: { branchId: data.branchId } });
        break;
      }
      case 'scope': {
        const { engagementDbId } = await setBranchScope(ctx, id, { scopeKey: data.scopeKey, obligationId: data.obligationId, mode: data.mode, params: data.params ?? null });
        await requestComplianceRegenerate(engagementDbId);
        await recordAuditEvent(ctx, {
          engagementId: id,
          action: 'branches.scope',
          summary: `Branch scope: ${data.obligationId} ${data.mode === null ? 'back to default' : data.mode === 'include' ? 'on' : 'off'} for ${data.scopeKey}`.slice(0, 500),
          metadata: { scopeKey: data.scopeKey, obligationId: data.obligationId, mode: data.mode, params: data.params ?? null },
        });
        break;
      }
      case 'registration': {
        const { engagementDbId } = await setBranchRegistration(ctx, id, data);
        // A registration date moves where the state's GST or PT filings start.
        if (data.item === 'gst' || data.item === 'pt') await requestComplianceRegenerate(engagementDbId);
        await recordAuditEvent(ctx, {
          engagementId: id,
          action: 'branches.registration',
          summary: `Branch registration: ${data.item} ${data.status.replace('_', ' ')} for ${data.scopeKey}`.slice(0, 500),
          metadata: { scopeKey: data.scopeKey, item: data.item, status: data.status, registeredOn: data.registeredOn ?? null },
        });
        break;
      }
      case 'request': {
        const page = await getBranchesPage(ctx, id);
        if (page.canEdit || ctx.role !== 'intern' || ctx.chat) return NextResponse.json({ error: 'not_permitted' }, { status: 403 });
        const target = await scopeRequestRecipients(ctx, id);
        if (target?.recipients.length) {
          await createNotificationsForUsers(
            target.recipients.map(({ userId, href }) => ({
              userId,
              kind: 'scope.request' as const,
              title: `${target.companyName}: branch change asked`,
              body: data.text,
              engagementId: target.engagementId,
              companyName: target.companyName,
              href,
              actorId: ctx.userId,
              actorName: ctx.name ?? undefined,
            })),
          );
        }
        await recordAuditEvent(ctx, { engagementId: id, action: 'branches.request', summary: `Asked for a branch change: ${data.text}`.slice(0, 500), metadata: { notified: target?.recipients.length ?? 0 } });
        return NextResponse.json({ ok: true, notified: target?.recipients.length ?? 0 });
      }
    }
    return NextResponse.json(await getBranchesPage(ctx, id));
  } catch (err) {
    return errorResponse(err, 'branches_update_failed');
  }
}
