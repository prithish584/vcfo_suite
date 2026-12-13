import 'server-only';

import { z } from 'zod';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { mayManageAdmins } from '@/lib/access/owner';
import { createAdminProfile, createInternProfile, createManagerProfile, listManagerOptions, listStaffPeople } from '@/db/repositories/profiles';
import { emailSchema } from '@/lib/api/schemas';
import { isFirmWideAdmin, ROLE_UI_LABEL } from '@/lib/auth';
import type { RowCheck } from '@/lib/ask/changeset/types';
import { TEMP_PASSWORD } from '@/views/admin/firm-people/types';
import { pickPerson } from '../clients/create';
import { jsonTarget, recheckOf } from '../shared';
import { defineAction, type ActionContext, type ActionRecheck } from '../types';

/**
 * A new staff account (a project manager, a project lead or a firm admin), created from chat after a
 * firm admin accepts the card. It calls the same repository functions as the People page's "Add
 * person" form (`POST /api/admin/people`) with the same temporary password, so the new person signs
 * in exactly as one added there would: with that password, or with Microsoft when the firm has it
 * set up. No email is sent, as on the People page. The email is the row's value, so the admin can
 * correct it on the card. Only firm admins see or apply it; never a super admin, developer or client.
 */
export const INVITE_ROLES = ['manager', 'intern', 'admin'] as const;

export const inviteInput = z.object({
  /** The display name; made from the email's first part when not given. */
  name: z.string().trim().max(120).optional(),
  /** manager (project manager), intern (project lead) or admin (firm admin). */
  role: z.enum(INVITE_ROLES).default('manager'),
  /** For a project lead only: the manager they report to, by name, email or id. */
  reportsToManager: z.string().trim().min(1).max(200).optional(),
  /** The person's work email, which becomes their sign-in. */
  value: emailSchema,
});
export type InviteInput = z.infer<typeof inviteInput>;

/** "bharath.kumar@firm.in" becomes "Bharath Kumar". */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  const words = local.split(/[._\-+]+/).filter((w) => /[a-z]/i.test(w));
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') || local;
}

/** The account that already holds this email, when there is one. */
async function existingAccount(actx: ActionContext, email: string) {
  const q = email.trim().toLowerCase();
  return (await listStaffPeople(actx.auth)).find((p) => p.email.trim().toLowerCase() === q) ?? null;
}

const roleLabel = (role: string) => ROLE_UI_LABEL[role as keyof typeof ROLE_UI_LABEL] ?? role;

async function check(actx: ActionContext, input: InviteInput): Promise<ActionRecheck & { managerId?: string }> {
  if (!isFirmWideAdmin(actx.auth.role)) {
    const checks: RowCheck[] = [{ rule: 'role', ok: false, message: 'Only a firm admin may add people.' }];
    return recheckOf(checks, { oldValue: '', value: input.value, displayOld: '', displayNew: input.value });
  }
  if (input.role === 'admin' && !mayManageAdmins(actx.auth.role)) {
    const checks: RowCheck[] = [{ rule: 'role', ok: false, message: 'Only a firm admin may add a firm admin.' }];
    return recheckOf(checks, { oldValue: '', value: input.value, displayOld: '', displayNew: input.value });
  }
  const existing = await existingAccount(actx, input.value);
  const checks: RowCheck[] = [
    existing
      ? { rule: 'duplicate', ok: false, message: `${input.value} already has an account (${roleLabel(existing.role)}).` }
      : { rule: 'duplicate', ok: true },
  ];
  let managerId: string | undefined;
  let managerLabel = '';
  if (input.role === 'intern' && input.reportsToManager) {
    const manager = pickPerson(await listManagerOptions(actx.auth), input.reportsToManager);
    if (manager) {
      managerId = manager.id;
      managerLabel = ` · reports to ${manager.name}`;
    } else {
      checks.push({ rule: 'manager', ok: false, message: `No single manager matches "${input.reportsToManager}".` });
    }
  }
  const name = input.name?.trim() || nameFromEmail(input.value);
  const shown = `${name} · ${input.value} · ${roleLabel(input.role)}${managerLabel} · signs in with the usual temporary password or Microsoft · no email is sent`;
  return { ...recheckOf(checks, { oldValue: '', value: input.value, displayOld: '', displayNew: shown }), managerId };
}

export const inviteUserAction = defineAction({
  name: 'users.invite',
  description:
    'Add a staff account (a project manager, a project lead or a firm admin) for a work email that has no account yet. The value is the person\'s email; role is manager, intern (project lead) or admin; name is optional. Before preparing it, the tool checks the email: if it already has an account, it answers with that account\'s role and prepares nothing, so name that person directly. When a new project names a lead or manager whose email has no account, prepare this first, wait for the decision, then prepare the project. No email is sent; the person signs in with the usual temporary password or Microsoft.',
  capability: 'Add a staff account (manager, project lead or admin)',
  input: inviteInput,
  // A card (T2): the agent may prepare it, and only a firm admin's Accept creates the account. It was
  // T4 until Dec 2026, which hid it from the agent, so the agent told admins it could not add staff.
  tier: 'T2',
  roles: ['super_admin', 'admin'],
  async instead(actx, input) {
    if (!isFirmWideAdmin(actx.auth.role)) return 'Only a firm admin may add people.';
    const existing = await existingAccount(actx, input.value);
    if (!existing) return null;
    return `${input.value} already has an account: ${existing.name}, ${roleLabel(existing.role)}${existing.status === 'active' ? '' : ` (${existing.status})`}. Nothing to add; name them by this email.`;
  },
  async preview(actx, input) {
    const { value: _value, ...target } = input;
    const { managerId: _managerId, ...checked } = await check(actx, input);
    return {
      title: `New ${roleLabel(input.role).toLowerCase()} ${input.name?.trim() || nameFromEmail(input.value)}`,
      tier: 'T2',
      // A staff account belongs to no client.
      engagementId: null,
      rows: [
        {
          action: 'users.invite',
          target: jsonTarget(target),
          label: `Sign-in email for the new ${roleLabel(input.role).toLowerCase()}`,
          oldValue: '',
          newValue: checked.value,
          displayOld: '',
          displayNew: checked.displayNew,
          sensitive: false,
          source: { kind: 'message' },
          checks: checked.checks,
          ...(checked.heldReason ? { heldReason: checked.heldReason } : {}),
        },
      ],
    };
  },
  async recheck(actx, input) {
    const { managerId: _managerId, ...checked } = await check(actx, input);
    return checked;
  },
  async execute(actx, input) {
    const { canApply, heldReason, managerId } = await check(actx, input);
    if (!canApply) return { ok: false, error: heldReason ?? 'A check failed.' };
    const fullName = input.name?.trim() || nameFromEmail(input.value);
    let created: { userId: string; name: string; email: string };
    try {
      if (input.role === 'admin') created = await createAdminProfile(actx.auth, { email: input.value, password: TEMP_PASSWORD, fullName });
      else if (input.role === 'manager') created = await createManagerProfile(actx.auth, { email: input.value, password: TEMP_PASSWORD, fullName });
      else created = await createInternProfile(actx.auth, { email: input.value, password: TEMP_PASSWORD, fullName, reportsToManagerId: managerId ?? null });
    } catch (error) {
      if (error instanceof Error && error.message === 'email_already_registered') return { ok: false, error: 'That email already has an account.' };
      throw error;
    }
    // The same audit lines the People page writes, marked as coming from Ask VCFO.
    const label = input.role === 'admin' ? 'firm admin' : input.role === 'manager' ? 'project manager' : 'project lead';
    await recordAuditEvent(actx.auth, {
      action: `${input.role}.create`,
      summary: `Created ${label} ${created.name}`,
      metadata: { email: created.email, via: 'ask' },
    });
    return {
      ok: true,
      summary: `Added ${created.name} (${created.email}) as ${label}. They sign in with the usual temporary password or with Microsoft.`,
      href: actx.auth.role === 'super_admin' ? '/app/super/team' : '/app/admin/people',
    };
  },
});
