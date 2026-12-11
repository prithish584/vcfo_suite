import 'server-only';
import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from '@/db/client';
import { engagements, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import {
  coerceOwnershipType,
  normalizeParentIndianRelationship,
  PARENT_ENTITY_ONLY_STEP_IDS,
  type Engagement,
  type OwnershipType,
  type ParentIndianRelationship,
} from '@/data/engagements';
import { isAdminOrManager, isFirmWideAdmin } from '@/lib/auth';
import { mayCreateProject, resolveCreateProjectManagerAssignment, type CreateProjectOrigin } from '@/lib/projects/create-project-scope';
import { listClientMemberEngagementIds } from '@/db/repositories/engagement-clients';
import { ensureEngagementLead } from '@/db/repositories/engagement-leads-membership';
import { ensureEngagementManager } from '@/db/repositories/engagement-managers-membership';
import { scopeFor } from './scope';
import { toAppEngagement } from './read';
import { createEngagement } from './write';
import { recordOnboardingStart } from '@/db/repositories/engagement-onboarding';
import {
  START_POINT_STAGE,
  defaultTrackFrom,
  startPointChecklistState,
  startPointOfStage,
  type HeldRegistration,
  type StartPoint,
} from '@/lib/projects/start-point';
import { getCachedCinLookup } from '@/db/repositories/cin-lookup';
import { companyToChecklistFacts } from '@/lib/cin-lookup/prefill';
import type { NormalizedCompanyData } from '@/lib/cin-lookup/types';

/**
 * How old a cached MCA record may be and still be saved on create. The form shows a record at most
 * 24 hours old; 48 hours lets a form left open overnight still save it, and an older record (one
 * nobody fetched for this form) is never written as the company's current directors.
 */
const MCA_RECORD_MAX_AGE_HOURS = 48;

/**
 * The MCA record the New project form fetched for this CIN, read from the lookup cache. Only an
 * existing company (a later start) has one. A missing table, row or a stale record never fails the create.
 */
async function cachedCompanyFor(ctx: AuthContext, cin: string | undefined, laterStart: boolean): Promise<NormalizedCompanyData | null> {
  if (!laterStart || !cin?.trim()) return null;
  try {
    return (await getCachedCinLookup(ctx, cin, { maxAgeHours: MCA_RECORD_MAX_AGE_HOURS }))?.data ?? null;
  } catch (err) {
    console.warn('[create-project] MCA record not read from the CIN cache', err instanceof Error ? err.message : err);
    return null;
  }
}

/** Client provisioning: the client profile lookup for welcome-email resend and the create-project flow. */

/** Load client profile email/name for welcome-email resend. */
export async function getClientProfileForEngagement(
  ctx: AuthContext,
  clientUserId: string,
): Promise<{ id: string; email: string; name: string | null } | null> {
  if (!isAdminOrManager(ctx.role)) return null;
  if (ctx.role === 'manager') {
    // Only a client on an engagement in this manager's scope (primary pointer
    // or engagement_clients membership); anything else reads as not found.
    const memberIds = await listClientMemberEngagementIds(clientUserId);
    const clientConds = [eq(engagements.clientUserId, clientUserId)];
    if (memberIds.length > 0) clientConds.push(inArray(engagements.id, memberIds));
    const clientMatch = clientConds.length === 1 ? clientConds[0] : or(...clientConds);
    const scope = await scopeFor(ctx);
    const [inScope] = await db
      .select({ id: engagements.id })
      .from(engagements)
      .where(and(scope, clientMatch))
      .limit(1);
    if (!inScope) return null;
  }
  const [row] = await db
    .select({ id: profiles.id, email: profiles.email, name: profiles.name })
    .from(profiles)
    .where(and(eq(profiles.id, clientUserId), eq(profiles.role, 'client')))
    .limit(1);
  return row ?? null;
}

export interface CreateProjectWithClientInput {
  companyName: string;
  companyType: string;
  /** Missing = subsidiary (the historical default). */
  ownershipType?: OwnershipType;
  /** Required for Indian subsidiary; forced to null otherwise. */
  parentIndianRelationship?: ParentIndianRelationship | null;
  entityLegalForm?: string;
  /** Optional seed; Part A is the capture point. Ignored for an independent company. */
  parentEntityName?: string;
  parentEntityAddress?: string;
  clientEmail: string;
  clientPassword: string;
  clientName?: string;
  /** WhatsApp destination in E.164. Stored on the client profile, not the engagement. */
  clientPhoneE164?: string;
  /** Explicit WhatsApp consent captured on the create form. */
  clientWhatsappConsent?: boolean;
  /** Primary lead (legacy). Prefer internIds when present. */
  internId?: string;
  /** One or more project leads (profiles.intern_id / profile id). First becomes primary. */
  internIds?: string[];
  /** Primary manager. Prefer managerIds when present. */
  managerId?: string;
  /** One or more project managers (profile UUIDs). First becomes primary. */
  managerIds?: string[];
  stage?: Engagement['stage'];
  health?: Engagement['health'];
  subsidiaryLegalName?: string;
  subsidiaryRegisteredAddress?: string;
  /** Already incorporated: seeded into the GST registration (reg-4) and certificate (pre-12) answers. */
  gstin?: string;
  cin?: string;
  /** Already incorporated: the company's PAN, kept on the certificate step (pre-12). */
  pan?: string;
  complianceQuestionnaire?: Record<string, boolean | number | string>;
  /**
   * Where SBC's work starts (client onboarding). It decides the stage, closes the checklist steps
   * done before onboarding and starts the project's onboarding. Missing = the start `stage` stands for.
   */
  startPoint?: StartPoint;
  /** ISO date; required for a Registrations or Compliances start. */
  incorporationDate?: string;
  /** "Track compliances from" (1st of a month). Defaults to 1 April of the current financial year. */
  trackFrom?: string;
  /** Registrations already held, recorded as completed steps with their number and date. */
  registrations?: HeldRegistration[];
  /**
   * One client login for several projects: the project joins this existing client profile and no
   * new login is made. `clientEmail` and `clientPassword` are then ignored.
   */
  existingClientUserId?: string;
}

export interface CreateProjectWithClientResult {
  engagement: Engagement;
  clientId: string;
  clientUserId: string;
  /** True when the project joined an existing client login; there is no new password to send. */
  existingClient: boolean;
}

/** India time today, `YYYY-MM-DD`. */
const todayIst = (now = new Date()) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/**
 * The existing client login a new project joins. Admins may pick any client; a manager only a
 * client already on one of their projects (the rule `getClientProfileForEngagement` applies).
 */
async function existingClientFor(ctx: AuthContext, clientUserId: string) {
  const profile = await getClientProfileForEngagement(ctx, clientUserId);
  if (!profile) throw new Error('client_not_found');
  const [row] = await db.select({ clientId: profiles.clientId }).from(profiles).where(eq(profiles.id, clientUserId)).limit(1);
  return { userId: profile.id, clientId: row?.clientId ?? '', email: profile.email, name: profile.name ?? profile.email };
}

/** A project lead creating from a card leads the project, under the manager they report to unless named. */
async function withLeadDefaults(ctx: AuthContext, input: CreateProjectWithClientInput): Promise<CreateProjectWithClientInput> {
  const hasLead = Boolean(input.internId?.trim() || input.internIds?.some((id) => id.trim()));
  const hasManager = Boolean(input.managerId?.trim() || input.managerIds?.some((id) => id.trim()));
  let managerId = input.managerId;
  if (!hasManager) {
    const [me] = await db.select({ reportsTo: profiles.reportsToManagerId }).from(profiles).where(eq(profiles.id, ctx.userId)).limit(1);
    managerId = me?.reportsTo ?? undefined;
  }
  return { ...input, ...(hasLead ? {} : { internIds: [ctx.userId] }), ...(managerId ? { managerId } : {}) };
}

async function uniqueEngagementSlug(companyName: string): Promise<string> {
  const { slugifyCompanyName } = await import('@/lib/slug');
  const base = slugifyCompanyName(companyName);
  let candidate = base;
  let suffix = 2;
  for (;;) {
    const [hit] = await db
      .select({ id: engagements.id })
      .from(engagements)
      .where(eq(engagements.slug, candidate))
      .limit(1);
    if (!hit) return candidate;
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
}

/**
 * Admin or manager: create client profile + engagement in one flow. A project lead may too, but only
 * when `opts.origin` is `ask_card` (a card they accepted in Ask VCFO); the lead then leads the new
 * project and its manager defaults to the manager they report to.
 *
 * This function never emails or messages anyone. The caller decides whether the welcome email goes
 * (the password is one-time, never logged here), so a bulk onboarding run simply does not send it.
 *
 * A later start (Registrations or Compliances, client onboarding M1) also sets the incorporation
 * date and the track-from month, closes the checklist steps done before onboarding
 * (`startPointChecklistState`), records the registrations held, starts the project's onboarding
 * and asks for the compliance calendar to be built.
 */
export async function createProjectWithClient(
  ctx: AuthContext,
  input: CreateProjectWithClientInput,
  opts: { origin?: CreateProjectOrigin } = {},
): Promise<CreateProjectWithClientResult> {
  if (!mayCreateProject(ctx.role, opts.origin)) {
    throw new Error('Only admins or managers may create projects');
  }
  if (ctx.role === 'intern') input = await withLeadDefaults(ctx, input);

  // Checked before any write so a rejected create leaves no orphan client profile.
  const ownershipType = coerceOwnershipType(input.ownershipType);
  const independent = ownershipType === 'independent';
  const companyType = independent ? 'domestic' : input.companyType;
  const parentIndianRelationship = normalizeParentIndianRelationship({
    ownershipType,
    companyType,
    parentIndianRelationship: input.parentIndianRelationship,
  });
  if (parentIndianRelationship.missing) {
    throw new Error('parent_indian_relationship_required');
  }

  const { primaryManagerId, uniqueManagerIds } = resolveCreateProjectManagerAssignment({
    role: ctx.role,
    userId: ctx.userId,
    managerId: input.managerId,
    managerIds: input.managerIds,
  });

  const leadKeysRaw = [
    ...(input.internIds ?? []),
    ...(input.internId ? [input.internId] : []),
  ]
    .map((id) => id.trim())
    .filter(Boolean);
  const uniqueLeadKeys = [...new Set(leadKeysRaw)];
  if (uniqueLeadKeys.length === 0) {
    throw new Error('Invalid internId — at least one project lead is required');
  }

  const {
    createClientProfile,
    resolveInternScopingId,
  } = await import('@/db/repositories/profiles');

  const resolvedLeadIds: string[] = [];
  for (const key of uniqueLeadKeys) {
    const resolved = await resolveInternScopingId(key);
    if (!resolved) {
      throw new Error('Invalid internId — no intern profile found');
    }
    if (!resolvedLeadIds.includes(resolved)) resolvedLeadIds.push(resolved);
  }
  const primaryLeadId = resolvedLeadIds[0];

  // The start point, when given, decides the stage; otherwise the stage stands for one. A caller
  // that sends a later stage with no start point and no incorporation date (the older form, the
  // Ask card) keeps the old behaviour: the stage is stored and the checklist stays as it is.
  const startPoint: StartPoint =
    input.startPoint ?? (input.incorporationDate?.trim() ? startPointOfStage(input.stage) : 'incorporation');
  const stage: Engagement['stage'] = input.startPoint ? START_POINT_STAGE[input.startPoint] : (input.stage ?? 'Pre-Incorporation');
  const laterStart = startPoint !== 'incorporation';
  const incorporationDate = input.incorporationDate?.trim() || null;
  if (laterStart && !incorporationDate) {
    throw new Error('incorporation_date_required');
  }

  const needsSubsidiary =
    (stage === 'Post-Incorporation' || stage === 'Operational Readiness') &&
    coerceOwnershipType(input.ownershipType) !== 'independent';
  const subsidiaryLegalName = input.subsidiaryLegalName?.trim() || null;
  const subsidiaryRegisteredAddress = input.subsidiaryRegisteredAddress?.trim() || null;
  if (needsSubsidiary) {
    if (!subsidiaryLegalName) {
      throw new Error('subsidiary_legal_name_required');
    }
    if (!subsidiaryRegisteredAddress) {
      throw new Error('subsidiary_registered_address_required');
    }
  }

  const existingClient = input.existingClientUserId ? await existingClientFor(ctx, input.existingClientUserId) : null;
  const clientName =
    input.clientName?.trim() || input.companyName.trim() || existingClient?.name || input.clientEmail.trim();

  const client =
    existingClient ??
    (await createClientProfile(ctx, {
      email: input.clientEmail,
      password: input.clientPassword,
      fullName: clientName,
      phoneE164: input.clientPhoneE164,
      // Consent only counts when a number was actually given.
      whatsappConsent: Boolean(input.clientWhatsappConsent && input.clientPhoneE164?.trim()),
    }, { origin: opts.origin }));

  const slug = await uniqueEngagementSlug(input.companyName);
  const health = input.health ?? 'on-track';

  // No parent board → no board resolution to draft or sign. Marking the two steps N/A up front
  // keeps the sequential gate flowing past them.
  const baseChecklist = independent
    ? Object.fromEntries(PARENT_ENTITY_ONLY_STEP_IDS.map((id) => [id, { status: 'not-applicable' as const }]))
    : {};
  // A later start closes what was done before onboarding and records the facts typed on the form:
  // the CIN and PAN on the certificate step, the GSTIN with the other registrations held.
  const registrations: HeldRegistration[] = [...(input.registrations ?? [])];
  if (input.gstin?.trim() && !registrations.some((r) => r.kind === 'gst')) {
    registrations.push({ kind: 'gst', number: input.gstin.trim() });
  }
  // A CIN fetched on the form left its MCA record in the cache: the capital, the registered office
  // and the directors come from it. A subsidiary's typed legal name and address win over MCA; a
  // standalone company has no legal-name field, so MCA's name goes on the certificate step rather
  // than the project name, which is often a short label.
  const company = await cachedCompanyFor(ctx, input.cin, laterStart);
  const companyFacts = company ? companyToChecklistFacts(company) : null;
  const checklistState = laterStart
    ? startPointChecklistState(
        {
          startPoint,
          incorporationDate,
          companyName: (needsSubsidiary ? subsidiaryLegalName : null) || company?.name || input.companyName.trim(),
          cin: input.cin,
          pan: input.pan,
          registrations,
          capital: companyFacts?.capital,
          registeredOffice: companyFacts
            ? {
                ...companyFacts.registeredOffice,
                ...(needsSubsidiary && subsidiaryRegisteredAddress ? { registeredOfficeCompleteAddress: subsidiaryRegisteredAddress } : {}),
              }
            : null,
        },
        baseChecklist,
      )
    : baseChecklist;
  const complianceStartOn = laterStart ? input.trackFrom?.trim() || defaultTrackFrom(todayIst()) : null;

  try {
    const row = await createEngagement(ctx, {
      slug,
      companyName: input.companyName.trim(),
      // A standalone company has no overseas parent, whatever the form sent.
      companyType,
      ownershipType,
      parentIndianRelationship: parentIndianRelationship.value,
      entityLegalForm: input.entityLegalForm ?? 'company',
      // Captured in SPICe+ Part A for a dependent company; a caller may still
      // seed them here. Never stored as empty strings.
      parentEntityName: independent ? null : input.parentEntityName?.trim() || null,
      parentEntityAddress: independent ? null : input.parentEntityAddress?.trim() || null,
      subsidiaryLegalName: needsSubsidiary && !independent ? subsidiaryLegalName : null,
      subsidiaryRegisteredAddress:
        needsSubsidiary && !independent ? subsidiaryRegisteredAddress : null,
      clientId: client.clientId,
      clientUserId: client.userId,
      internId: primaryLeadId,
      managerId: primaryManagerId,
      adminId: isFirmWideAdmin(ctx.role) ? ctx.userId : null,
      clientName,
      stage,
      health,
      checklistState,
      ...(laterStart ? { incorporationDate, complianceStartOn } : {}),
      complianceQuestionnaire: input.complianceQuestionnaire ?? {},
    }, { origin: opts.origin });

    for (const leadId of resolvedLeadIds) {
      await ensureEngagementLead({
        engagementDbId: row.id,
        internId: leadId,
        invitedBy: ctx.userId,
      });
    }
    for (const mid of uniqueManagerIds.length ? uniqueManagerIds : [primaryManagerId]) {
      await ensureEngagementManager({
        engagementDbId: row.id,
        managerId: mid,
        invitedBy: ctx.userId,
      });
    }

    if (company?.directors.length) {
      try {
        const { seedDirectorsFromMca } = await import('@/db/repositories/board-meetings/directors');
        await seedDirectorsFromMca(row.id, company.directors, ctx.userId);
      } catch (err) {
        // The directors can be added by hand on the client record; the project itself is made.
        console.warn('[create-project] MCA directors not saved', row.id, err instanceof Error ? err.message : err);
      }
    }

    if (laterStart) {
      await recordOnboardingStart(ctx, row.id, { startPhase: startPoint, registrationsRecorded: registrations.length > 0 });
      // The calendar runs from the track-from month; build it now rather than at 06:00.
      const { requestComplianceRegenerate } = await import('@/lib/compliance/regenerate-event');
      await requestComplianceRegenerate(row.id);
    }

    return {
      engagement: toAppEngagement(row, { email: client.email, name: client.name }),
      clientId: client.clientId,
      clientUserId: client.userId,
      existingClient: Boolean(existingClient),
    };
  } catch (err) {
    // Best-effort cleanup of the orphaned client profile; an existing client is never removed.
    if (!existingClient) await db.delete(profiles).where(eq(profiles.id, client.userId));
    throw err;
  }
}
