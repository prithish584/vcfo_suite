import 'server-only';
import { randomBytes } from 'node:crypto';
import { desc, inArray, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  complianceEvidenceFiles,
  complianceImports,
  engagementLeads,
  engagementManagers,
  engagementOnboarding,
  profiles,
} from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { appEngagementId, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import type { CreateProjectOrigin } from '@/lib/projects/create-project-scope';
import { startPointOfStage } from '@/lib/projects/start-point';
import type { BulkCreateInput, BulkExistingProject, BulkPerson } from '@/lib/onboarding/bulk/types';
import type { RegisterImport, RegisterProject } from '@/lib/onboarding/bulk/register';
import {
  createProjectWithClient,
  listEngagements,
  setSharepointFolder,
  type SharepointFolderLink,
} from '@/db/repositories/engagements';
import { listInternOptions, listManagerOptions } from '@/db/repositories/profiles';
import { holdsBox } from '@/lib/access/effective';

/**
 * THE ONBOARDING REGISTER AND BULK CREATE (client onboarding M5).
 *
 * Access: the register reads the projects `listEngagements` returns for the person, so a firm admin
 * sees every project and a manager only their own. Project leads, clients and everyone else get
 * nothing. Only firm admins (super admin and admin) create projects in bulk; a manager sees the
 * register but cannot create from it.
 *
 * Bulk create calls `createProjectWithClient`, which never emails or messages anyone, and this file
 * sends nothing either: no welcome email, no WhatsApp and no team notice. The client login gets a
 * random password, so no client can sign in until the firm sends a welcome or a reset on purpose.
 */

/**
 * The origin bulk create passes to `createProjectWithClient`. Only admins create here, and an admin
 * may create from any origin, so `form` behaves the same as an `onboarding` origin would.
 * `CreateProjectOrigin` has no `onboarding` value yet; when it gains one, change this word only.
 */
const BULK_ORIGIN: CreateProjectOrigin = 'form';

/** Projects with their onboarding, team, tracker import and evidence, for the register. */
export async function listRegisterProjects(ctx: AuthContext): Promise<RegisterProject[]> {
  // Zoho profiles (Z4): the Onboarding box decides; the role still scopes the projects listed.
  if (!holdsBox(ctx, 'onboarding.view')) throw new Error('not_permitted');
  const rows = await listEngagements(ctx);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const [onboardingRows, leadRows, managerRows, importRows, evidenceRows] = await Promise.all([
    db
      .select({
        engagementId: engagementOnboarding.engagementId,
        startPhase: engagementOnboarding.startPhase,
        status: engagementOnboarding.status,
        steps: engagementOnboarding.steps,
        liveAt: engagementOnboarding.liveAt,
      })
      .from(engagementOnboarding)
      .where(inArray(engagementOnboarding.engagementId, ids)),
    db
      .select({ engagementId: engagementLeads.engagementId, internId: engagementLeads.internId })
      .from(engagementLeads)
      .where(inArray(engagementLeads.engagementId, ids)),
    db
      .select({ engagementId: engagementManagers.engagementId, managerId: engagementManagers.managerId })
      .from(engagementManagers)
      .where(inArray(engagementManagers.engagementId, ids)),
    db
      .select({
        engagementId: complianceImports.engagementId,
        kind: complianceImports.kind,
        fileName: complianceImports.fileName,
        status: complianceImports.status,
        createdAt: complianceImports.createdAt,
        publishedAt: complianceImports.publishedAt,
      })
      .from(complianceImports)
      .where(inArray(complianceImports.engagementId, ids))
      .orderBy(desc(complianceImports.createdAt)),
    db
      .select({
        engagementId: complianceEvidenceFiles.engagementId,
        files: sql<number>`count(*)::int`,
        attached: sql<number>`(count(*) filter (where ${complianceEvidenceFiles.outcome} in ('attached', 'filed_date_set')))::int`,
      })
      .from(complianceEvidenceFiles)
      .where(inArray(complianceEvidenceFiles.engagementId, ids))
      .groupBy(complianceEvidenceFiles.engagementId),
  ]);

  // Names for the team column: leads are keyed by intern id or profile id, managers by profile id.
  const internKeys = new Set<string>();
  for (const r of rows) if (r.internId) internKeys.add(r.internId);
  for (const r of leadRows) internKeys.add(r.internId);
  const managerIds = new Set<string>();
  for (const r of rows) if (r.managerId) managerIds.add(r.managerId);
  for (const r of managerRows) managerIds.add(r.managerId);
  const people = await db
    .select({ id: profiles.id, internId: profiles.internId, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(inArray(profiles.role, ['intern', 'manager', 'admin', 'super_admin']));
  const nameOf = new Map<string, string>();
  for (const p of people) {
    const name = p.name?.trim() || p.email;
    nameOf.set(p.id, name);
    if (p.internId?.trim()) nameOf.set(p.internId.trim(), name);
  }

  const onboardingBy = new Map(onboardingRows.map((r) => [r.engagementId, r]));
  const leadsBy = new Map<string, string[]>();
  for (const r of leadRows) leadsBy.set(r.engagementId, [...(leadsBy.get(r.engagementId) ?? []), r.internId]);
  const managersBy = new Map<string, string[]>();
  for (const r of managerRows) managersBy.set(r.engagementId, [...(managersBy.get(r.engagementId) ?? []), r.managerId]);
  // Rows come newest first, so the first one per project and kind is its latest import.
  const latest = new Map<string, RegisterImport>();
  for (const r of importRows) {
    const key = `${r.engagementId}:${r.kind}`;
    if (latest.has(key)) continue;
    latest.set(key, {
      fileName: r.fileName ?? null,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
    });
  }
  const evidenceBy = new Map(evidenceRows.map((r) => [r.engagementId, r]));

  const names = (keys: Array<string | null | undefined>) => {
    const out: string[] = [];
    for (const key of keys) {
      const name = key ? nameOf.get(key) : undefined;
      if (name && !out.includes(name)) out.push(name);
    }
    return out;
  };

  return rows.map((r) => {
    const ob = onboardingBy.get(r.id);
    const ev = evidenceBy.get(r.id);
    return {
      id: appEngagementId(r.id),
      slug: r.slug ?? null,
      companyName: r.companyName,
      stage: r.stage,
      startPoint: ob?.startPhase ?? startPointOfStage(r.stage),
      complianceStartOn: r.complianceStartOn ?? null,
      leads: names([r.internId, ...(leadsBy.get(r.id) ?? [])]),
      managers: names([r.managerId, ...(managersBy.get(r.id) ?? [])]),
      sharepointFolderId: r.sharepointFolderId ?? null,
      sharepointFolderName: r.sharepointFolderName ?? null,
      onboarding: ob ? { status: ob.status, steps: ob.steps ?? {}, liveAt: ob.liveAt ? ob.liveAt.toISOString() : null } : null,
      tracker: latest.get(`${r.id}:tracker`) ?? null,
      evidence: latest.get(`${r.id}:evidence`) ?? null,
      evidenceAttached: Number(ev?.attached ?? 0),
      evidenceFiles: Number(ev?.files ?? 0),
    };
  });
}

/** What the bulk validator compares rows with: the people, the projects and the emails in use. */
export async function bulkCreateLookups(ctx: AuthContext): Promise<{
  leads: BulkPerson[];
  managers: BulkPerson[];
  projects: BulkExistingProject[];
  takenEmails: Set<string>;
}> {
  if (!isFirmWideAdmin(ctx.role) || ctx.chat) throw new Error('not_permitted');
  const [leads, managers, projects, emails] = await Promise.all([
    listInternOptions(ctx),
    listManagerOptions(ctx),
    listEngagements(ctx),
    db.select({ email: profiles.email }).from(profiles),
  ]);
  return {
    leads: leads.map((l) => ({ id: l.id, name: l.name, email: l.email })),
    managers: managers.map((m) => ({ id: m.id, name: m.name, email: m.email })),
    projects: projects.map((p) => ({ id: appEngagementId(p.id), companyName: p.companyName, sharepointFolderId: p.sharepointFolderId ?? null })),
    takenEmails: new Set(emails.map((e) => e.email.trim().toLowerCase())),
  };
}

/** A one-time password nobody is told: the client signs in only after a welcome or a reset. */
function unsentPassword(): string {
  return `Ob-${randomBytes(18).toString('base64url')}`;
}

export interface OnboardingProjectCreated {
  engagementId: string;
  slug: string | null;
  companyName: string;
  clientUserId: string;
  folderLinked: boolean;
  folderNote: string | null;
}

/**
 * Creates one project from a checked bulk row, links its SharePoint folder and builds its calendar.
 * Firm admins only. Nothing is sent to anyone (see the file header).
 */
export async function createOnboardingProject(
  ctx: AuthContext,
  input: BulkCreateInput,
  folderLink: SharepointFolderLink | null,
): Promise<OnboardingProjectCreated> {
  if (!isFirmWideAdmin(ctx.role) || ctx.chat) throw new Error('not_permitted');
  const subsidiary = Boolean(input.parentCompany);
  const created = await createProjectWithClient(
    ctx,
    {
      companyName: input.companyName,
      // A subsidiary named in the file is taken to have an overseas parent, the firm's usual client.
      companyType: subsidiary ? 'foreign' : 'domestic',
      ownershipType: subsidiary ? 'subsidiary' : 'independent',
      entityLegalForm: 'company',
      parentEntityName: input.parentCompany ?? undefined,
      subsidiaryLegalName: subsidiary ? input.companyName : undefined,
      subsidiaryRegisteredAddress: input.registeredAddress ?? undefined,
      clientEmail: input.clientEmail,
      clientPassword: unsentPassword(),
      clientName: input.companyName,
      internIds: input.leadIds,
      managerIds: input.managerIds,
      startPoint: input.startPoint,
      incorporationDate: input.incorporationDate ?? undefined,
      trackFrom: input.trackFrom ?? undefined,
      cin: input.cin ?? undefined,
    },
    { origin: BULK_ORIGIN },
  );

  let folderLinked = false;
  let folderNote: string | null = null;
  if (folderLink) {
    try {
      await setSharepointFolder(ctx, created.engagement.id, folderLink);
      folderLinked = true;
    } catch (err) {
      // The project stands; the folder can be linked from the project later.
      console.error('[onboarding-register] folder link failed', created.engagement.id, err instanceof Error ? err.message : err);
      folderNote = 'The project was created, but its folder could not be linked. Link it from the project.';
    }
  }

  // A later start builds its calendar inside `createProjectWithClient`. An Incorporation start asks
  // for it here, as the create form's route does.
  if (input.startPoint === 'incorporation') {
    const { requestComplianceRegenerate } = await import('@/lib/compliance/regenerate-event');
    await requestComplianceRegenerate(engagementDbId(created.engagement.id));
  }

  return {
    engagementId: created.engagement.id,
    slug: created.engagement.slug ?? null,
    companyName: created.engagement.companyName,
    clientUserId: created.clientUserId,
    folderLinked,
    folderNote,
  };
}
