import 'server-only';

import { clientTempPassword } from '@/lib/password/client-temp-password';
import { z } from 'zod';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { createProjectWithClient, listEngagements } from '@/db/repositories/engagements';
import { isEmailRegistered, listInternOptions, listManagerOptions, listStaffPeople } from '@/db/repositories/profiles';
import { isFirmWideAdmin, ROLE_UI_LABEL } from '@/lib/auth';
import {
  companyNameSchema,
  companyTypeSchema,
  emailSchema,
  heldRegistrationSchema,
  isoDateSchema,
  ownershipTypeSchema,
  parentIndianRelationshipSchema,
  startPointSchema,
  trackFromSchema,
} from '@/lib/api/schemas';
import { requestComplianceRegenerate } from '@/lib/compliance/regenerate-event';
import { resolvePortalUrl, sendWelcomeEmail } from '@/lib/email/welcome-email';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { projectPathForRole } from '@/lib/projects/project-step-path';
import { HELD_REGISTRATIONS, START_POINT_LABEL, START_POINT_STAGE } from '@/lib/projects/start-point';
import type { RowCheck } from '@/lib/ask/changeset/types';
import { jsonTarget, recheckOf, STAFF_ROLES } from '../shared';
import { defineAction, type ActionContext, type ActionRecheck } from '../types';

/**
 * A new client and its project, created from chat after the person accepts the card (SPEC Changes 6,
 * item 2.3). It is the same `createProjectWithClient` the Create project form calls, with the
 * `ask_card` origin, which also admits a project lead (who then leads the project under the manager
 * they report to). The client's email is the row's value, so the person can correct it on the card.
 * The welcome email is off unless the card says it goes; with it off, the client signs in later with
 * a reset or a resent welcome, because the password made here is never stored or shown.
 *
 * An existing company starts later (client onboarding): at Registrations or Compliances, with its
 * date of incorporation, the month the calendar tracks from and the registrations it already holds.
 * The repository then closes the steps done before onboarding and builds the calendar.
 */
export const createInput = z.object({
  companyName: companyNameSchema,
  /** Foreign or Indian parent. A foreign subsidiary is the firm's usual client. */
  companyType: companyTypeSchema.default('foreign'),
  ownershipType: ownershipTypeSchema.default('subsidiary'),
  /** Only for an Indian subsidiary (domestic + subsidiary). */
  parentIndianRelationship: parentIndianRelationshipSchema.optional(),
  /** The client contact's name; the company name when not given. */
  clientName: z.string().trim().max(120).optional(),
  /** The project lead, by name, email or id. Admins and managers name one; a project lead leads it themselves. */
  lead: z.string().trim().min(1).max(200).optional(),
  /** The project manager, by name, email or id. A manager manages it themselves; a lead's manager is the one they report to. */
  manager: z.string().trim().min(1).max(200).optional(),
  /** Where SBC's work starts: incorporation (a new company), registrations or compliances (an existing one). */
  startPoint: startPointSchema.default('incorporation'),
  /** Date of incorporation, YYYY-MM-DD. Required for a registrations or compliances start. */
  incorporationDate: isoDateSchema.optional(),
  /** The first month the calendar tracks, YYYY-MM-DD (stored as the 1st). Missing = 1 April of this financial year. */
  trackFrom: trackFromSchema.optional(),
  /** Registrations the company already holds, each with its number and date of registration. */
  registrations: z.array(heldRegistrationSchema).max(8).optional(),
  cin: z.string().trim().toUpperCase().regex(/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/, 'invalid_cin').optional(),
  gstin: z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/, 'invalid_gstin').optional(),
  /** A subsidiary that starts later: its legal name (the company name when not given) and registered address. */
  subsidiaryLegalName: z.string().trim().max(240).optional(),
  subsidiaryRegisteredAddress: z.string().trim().max(2000).optional(),
  /** Send the welcome email with the sign-in details. Off unless the person asked for it. */
  sendWelcomeEmail: z.boolean().default(false),
  /** The client's email, which becomes their sign-in. */
  value: emailSchema,
});
export type CreateInput = z.infer<typeof createInput>;

type Person = { id: string; profileId?: string; name: string; email: string };

/** A name, email or id matched once, ignoring case; null when none or more than one match. */
export function pickPerson(people: readonly Person[], key: string | undefined): Person | null {
  const q = key?.trim().toLowerCase();
  if (!q) return null;
  const exact = people.filter((p) => p.id.toLowerCase() === q || p.profileId?.toLowerCase() === q || p.email.toLowerCase() === q);
  if (exact.length === 1) return exact[0]!;
  const named = people.filter((p) => p.name.toLowerCase() === q || p.name.toLowerCase().includes(q));
  return named.length === 1 ? named[0]! : null;
}

/**
 * What to do about a lead or manager email that matched no one in the picker: the account it
 * belongs to under another role, or a firm admin adds the person on the Firm people page first.
 */
async function noAccountHint(actx: ActionContext, key: string | undefined, wanted: 'manager' | 'intern'): Promise<string> {
  if (!key || !key.includes('@')) return '';
  const q = key.trim().toLowerCase();
  const people = await listStaffPeople(actx.auth).catch(() => [] as Awaited<ReturnType<typeof listStaffPeople>>);
  const found = people.find((p) => p.email.trim().toLowerCase() === q);
  const label = (role: string) => ROLE_UI_LABEL[role as keyof typeof ROLE_UI_LABEL] ?? role;
  if (found) {
    return ` ${key} belongs to ${found.name || key}, who is a ${label(found.role)}, not a ${label(wanted)}${found.status === 'active' ? '' : ` (${found.status})`}. Name a ${label(wanted)} instead, or change their role on the People page.`;
  }
  return isFirmWideAdmin(actx.auth.role)
    ? ` ${key} has no account yet. Prepare a users.invite card for them as a ${label(wanted)} first, then prepare this card again.`
    : ` ${key} has no account yet. Ask a firm admin to add them as a ${label(wanted)} on the Firm people page, then prepare this card again.`;
}

interface Team {
  leadId?: string;
  managerId?: string;
  leadLabel: string;
  managerLabel: string;
  checks: RowCheck[];
}

/** Who leads and manages the new project, read through the same pickers the form uses. */
async function resolveTeam(actx: ActionContext, input: CreateInput): Promise<Team> {
  const role = actx.auth.role;
  if (role === 'intern') {
    return { leadLabel: 'you', managerLabel: 'the manager you report to', checks: [{ rule: 'team', ok: true }] };
  }
  const checks: RowCheck[] = [];
  const leads = await listInternOptions(actx.auth).catch(() => [] as Person[]);
  const lead = pickPerson(leads, input.lead);
  if (!lead) checks.push({ rule: 'lead', ok: false, message: input.lead ? `No single project lead matches "${input.lead}".${await noAccountHint(actx, input.lead, 'intern')}` : 'Name the project lead.' });
  const manager: Person | null =
    role === 'manager' ? { id: actx.auth.userId, name: 'you', email: actx.auth.email } : pickPerson(await listManagerOptions(actx.auth).catch(() => [] as Person[]), input.manager);
  if (!manager) checks.push({ rule: 'manager', ok: false, message: input.manager ? `No single manager matches "${input.manager}".${await noAccountHint(actx, input.manager, 'manager')}` : 'Name the project manager.' });
  if (checks.length === 0) checks.push({ rule: 'team', ok: true });
  return { leadId: lead?.id, managerId: manager?.id, leadLabel: lead?.name ?? '—', managerLabel: manager?.name ?? '—', checks };
}

async function check(actx: ActionContext, input: CreateInput): Promise<ActionRecheck & { team: Team }> {
  const team = await resolveTeam(actx, input);
  const name = input.companyName.trim().toLowerCase();
  const existing = (await listEngagements(actx.auth)).some((e) => !e.deletedAt && e.companyName.trim().toLowerCase() === name);
  const emailTaken = await isEmailRegistered(actx.auth, input.value).catch(() => false);
  const indianSubsidiary = input.ownershipType === 'subsidiary' && input.companyType === 'domestic';
  const laterStart = input.startPoint !== 'incorporation';
  const kinds = (input.registrations ?? []).map((r) => r.kind);
  const checks: RowCheck[] = [
    existing ? { rule: 'duplicate', ok: false, message: `${input.companyName} is already a client.` } : { rule: 'duplicate', ok: true },
    emailTaken
      ? { rule: 'client_email', ok: false, message: `${input.value} already has an account. Use a different client email.` }
      : { rule: 'client_email', ok: true },
    indianSubsidiary && !input.parentIndianRelationship
      ? { rule: 'parent', ok: false, message: 'Say whether the Indian parent invests or lends its name only.' }
      : { rule: 'parent', ok: true },
    laterStart && !input.incorporationDate
      ? { rule: 'incorporation_date', ok: false, message: `Give the date of incorporation for a ${START_POINT_LABEL[input.startPoint]} start.` }
      : { rule: 'incorporation_date', ok: true },
    laterStart && input.ownershipType === 'subsidiary' && !input.subsidiaryRegisteredAddress
      ? { rule: 'subsidiary_address', ok: false, message: 'Give the company’s registered address; a subsidiary that starts later needs it.' }
      : { rule: 'subsidiary_address', ok: true },
    new Set(kinds).size !== kinds.length
      ? { rule: 'registrations', ok: false, message: 'Name each registration held once.' }
      : { rule: 'registrations', ok: true },
    ...team.checks,
  ];
  const kind = input.ownershipType === 'independent' ? 'standalone company' : `${input.companyType} subsidiary`;
  const shown = [
    input.value,
    `${input.companyName} (${kind})`,
    `led by ${team.leadLabel}, managed by ${team.managerLabel}`,
    ...(laterStart
      ? [
          `starts at ${START_POINT_LABEL[input.startPoint]}${input.incorporationDate ? `, incorporated ${input.incorporationDate}` : ''}`,
          ...(kinds.length ? [`holds ${kinds.map((k) => HELD_REGISTRATIONS[k].label).join(', ')}`] : []),
        ]
      : []),
    input.sendWelcomeEmail ? 'welcome email goes' : 'no welcome email',
  ].join(' · ');
  return { ...recheckOf(checks, { oldValue: '', value: input.value, displayOld: '', displayNew: shown }), team };
}

export const createProjectWithClientAction = defineAction({
  name: 'clients.createProjectWithClient',
  description:
    'Create a new client and its incorporation project (the client portal sign-in and the project), for a company that is not a client yet. The value is the client contact\'s email. Name the project lead and, for an admin, the manager, by name or email; an email is matched to the existing account. When a lead or manager email has no account: if you have the users.invite tool, prepare an invite card for each missing person first (role intern for a project lead, manager for a manager), wait for the decision, then prepare this card; without that tool, say in one line that a firm admin adds them on the Firm people page. companyType is foreign (the parent is outside India) or domestic (the parent is an Indian company); ownershipType is subsidiary or independent (no parent). For a domestic subsidiary set parentIndianRelationship to investing (the Indian parent puts money in) or name_only (it only lends its name); when the person has already answered that, carry the answer and do not ask again. Keep every value the person gave earlier in the chat when you prepare this card again. Leave sendWelcomeEmail false unless the person asked for the welcome email. For an existing company that SBC takes over later, set startPoint to registrations or compliances and give incorporationDate, and trackFrom and the registrations held (gst, tan, pf, esi, pt, se, iec, stpi with number and date) when the person gives them.',
  capability: 'Create a new client and project',
  input: createInput,
  tier: 'T2',
  roles: STAFF_ROLES,
  async preview(actx, input) {
    const { value: _value, ...target } = input;
    const { team: _team, ...checked } = await check(actx, input);
    return {
      title: `New client ${input.companyName}`,
      tier: 'T2',
      // A new client has no project yet, so the card is not tied to one.
      engagementId: null,
      rows: [
        {
          action: 'clients.createProjectWithClient',
          target: jsonTarget(target),
          label: `Client email for ${input.companyName}`,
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
    const { team: _team, ...checked } = await check(actx, input);
    return checked;
  },
  async execute(actx, input) {
    const { team, canApply, heldReason } = await check(actx, input);
    if (!canApply) return { ok: false, error: heldReason ?? 'A check failed.' };
    // The shared client temporary password (Secrets Manager); the client changes it at first sign-in.
    const password = await clientTempPassword();
    let created: Awaited<ReturnType<typeof createProjectWithClient>>;
    try {
      created = await createProjectWithClient(
        actx.auth,
        {
          companyName: input.companyName,
          companyType: input.companyType,
          ownershipType: input.ownershipType,
          parentIndianRelationship: input.parentIndianRelationship ?? null,
          clientEmail: input.value,
          clientPassword: password,
          clientName: input.clientName,
          startPoint: input.startPoint,
          stage: START_POINT_STAGE[input.startPoint],
          ...(input.startPoint !== 'incorporation'
            ? {
                incorporationDate: input.incorporationDate,
                trackFrom: input.trackFrom,
                registrations: input.registrations,
                cin: input.cin,
                gstin: input.gstin,
                subsidiaryLegalName: input.subsidiaryLegalName || input.companyName,
                subsidiaryRegisteredAddress: input.subsidiaryRegisteredAddress,
              }
            : {}),
          ...(team.leadId ? { internIds: [team.leadId] } : {}),
          ...(team.managerId ? { managerId: team.managerId } : {}),
        },
        { origin: 'ask_card' },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message === 'email_already_registered') return { ok: false, error: 'That email already has an account. Change the email on the card.' };
      if (message === 'incorporation_date_required') return { ok: false, error: 'Give the date of incorporation and prepare it again.' };
      if (message.includes('managerId')) return { ok: false, error: 'The project needs a manager. Name one and prepare it again.' };
      if (message.includes('internId')) return { ok: false, error: 'The project needs a project lead. Name one and prepare it again.' };
      throw error;
    }
    const engagement = created.engagement;
    // Every statutory compliance applies to a new company until its questionnaire says otherwise. A
    // later start already asked for its calendar inside createProjectWithClient.
    if (input.startPoint === 'incorporation') await requestComplianceRegenerate(engagementDbId(engagement.id));
    let welcome = 'No welcome email was sent.';
    if (input.sendWelcomeEmail) {
      const sent = await sendWelcomeEmail({
        clientEmail: input.value,
        clientName: input.clientName?.trim() || input.companyName.trim(),
        companyName: input.companyName.trim(),
        stage: engagement.stage,
        health: engagement.health,
        createdAt: engagement.createdAt,
        clientPassword: password,
        engagementProgressCc: [],
        managerName: actx.auth.name,
        managerEmail: actx.auth.email,
        portalUrl: resolvePortalUrl(),
      }).catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : 'failed' }));
      welcome = sent.ok ? `The welcome email went to ${input.value}.` : 'The welcome email could not be sent; resend it from the project.';
    }
    await recordAuditEvent(actx.auth, {
      engagementId: engagement.id,
      action: 'engagement.create',
      summary: `Created project ${engagement.companyName}`,
      metadata: {
        via: 'ask',
        clientId: created.clientId,
        clientUserId: created.clientUserId,
        welcomeEmailRequested: input.sendWelcomeEmail,
        startPoint: input.startPoint,
      },
      result: 'ok',
    });
    return { ok: true, summary: `Created the client ${engagement.companyName} and its project. ${welcome}`, href: projectPathForRole(actx.auth.role, engagement) };
  },
});
