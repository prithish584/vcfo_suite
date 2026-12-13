import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearGuardLookups, requireAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { changeStaffRole } from '@/db/repositories/profiles';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  /** `admin` is Make admin; `manager` is Remove admin (back to project manager). */
  role: z.enum(['admin', 'manager']),
});

const ROLE_WORD: Record<string, string> = {
  admin: 'firm admin',
  manager: 'project manager',
  intern: 'project lead',
};

const FRIENDLY: Record<string, string> = {
  only_admins_manage_admins: 'Only a firm admin can make or remove a firm admin.',
  cannot_change_own_role: 'You cannot change your own role.',
  cannot_remove_last_admin: 'The firm must keep at least one firm admin.',
  already_admin: 'This person is already a firm admin.',
  role_not_changeable: 'Only a project manager or project lead can be made a firm admin, and only a firm admin can be removed.',
  role_not_allowed: 'That role cannot be set here.',
  person_not_active: 'This account is not active.',
  not_found: 'Account not found.',
};

const FORBIDDEN = new Set(['only_admins_manage_admins', 'cannot_change_own_role', 'cannot_remove_last_admin']);

/**
 * POST /api/admin/people/[id]/role — Make admin or Remove admin from People.
 * The repository allows firm admins and the super admin (`mayManageAdmins`) and keeps one admin.
 */
export async function POST(request: Request, ctx: Ctx) {
  const auth = noDemo(await requireAdmin());
  if (auth.ok === false) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const { id } = await ctx.params;
  if (!id?.trim()) {
    return NextResponse.json({ ok: false, error: 'missing_id' }, { status: 400 });
  }

  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) {
    return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  }

  try {
    const changed = await changeStaffRole(auth.ctx, id.trim(), body.data.role);
    // This instance forgets its cached lookups so the new role applies on the next request here.
    clearGuardLookups();
    await recordAuditEvent(auth.ctx, {
      action: 'account.role_change',
      summary: `Changed ${changed.name} from ${ROLE_WORD[changed.previousRole] ?? changed.previousRole} to ${ROLE_WORD[changed.role]}`,
      metadata: {
        profileId: changed.id,
        email: changed.email,
        previousRole: changed.previousRole,
        role: changed.role,
      },
    });
    return NextResponse.json({ ok: true, ...changed });
  } catch (err) {
    const message = publicErrorMessage(err, 'role_change_failed');
    const status = message === 'not_found' ? 404 : FORBIDDEN.has(message) ? 403 : message in FRIENDLY ? 409 : 400;
    return NextResponse.json({ ok: false, error: FRIENDLY[message] ?? message }, { status });
  }
}
