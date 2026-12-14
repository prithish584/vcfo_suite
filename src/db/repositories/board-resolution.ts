import 'server-only';

import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { engagementBoardResolutions, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { BoardResolutionDoc } from '@/lib/board-resolution/board-resolution';
import { parseBoardResolutionRpcPayload } from '@/lib/board-resolution/board-resolution';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import {
  checklistStateFromRow,
  getEngagementById,
  patchChecklistItem,
  toAppEngagement,
  type EngagementChecklistState,
} from '@/db/repositories/engagements';
import { isFirmWideAdmin } from '@/lib/auth';
import { holdsApprove, NO_APPROVE_BOX, selfApprovalReason } from '@/lib/access/approve';
import { internLeadManagerRequestPatch, isLeadRequestPending } from '@/lib/checklist/checklist-item-review';
import { MANAGER_APPROVAL_STEP_ID } from '@/lib/incorporation/pre-inc-direct-flow';
import { ChecklistStepLockedError, staffStatusLockMessage } from '@/lib/checklist/checklist-step-gate';
import { directorResponsesFromState } from '@/lib/incorporation/proposed-directors';
import { validateBoardResolutionGeneration } from '@/lib/api/board-resolution-errors';

/** Lead edits while the manager decides are refused with this text. */
export const BOARD_RESOLUTION_WITH_MANAGER = 'The board resolution is with your manager.';

/**
 * BOARD RESOLUTION REPOSITORY.
 *
 * >>> ACCESS CONTROL (Path A) <<<
 * Scoped via getEngagementById (four-role):
 *   admin: all engagements
 *   manager: owned engagements (manager_id / legacy admin_id)
 *   intern: via assigned engagement; updates only while status = draft
 *           (repairFinalizedStorage is the exception for corrupt-file repair)
 *   client: read via own engagement; may set signed_* after finalize
 */

function toIso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

function mapRow(row: typeof engagementBoardResolutions.$inferSelect): BoardResolutionDoc {
  const doc = mapRowBase(row);
  return { ...doc, sentToClientAt: toIso(row.sentToClientAt), sentToClientBy: row.sentToClientBy ?? null };
}

function mapRowBase(row: typeof engagementBoardResolutions.$inferSelect): BoardResolutionDoc {
  return (
    parseBoardResolutionRpcPayload({
      content: row.content,
      status: row.status,
      storagePath: row.storagePath,
      storage_path: row.storagePath,
      draftedAt: toIso(row.draftedAt),
      finalizedAt: toIso(row.finalizedAt),
      finalizedBy: row.finalizedBy,
      updatedAt: toIso(row.updatedAt),
      templateFingerprint: row.templateFingerprint,
      template_fingerprint: row.templateFingerprint,
      signedStoragePath: row.signedStoragePath,
      signed_storage_path: row.signedStoragePath,
      signedUploadedAt: toIso(row.signedUploadedAt),
      signed_uploaded_at: toIso(row.signedUploadedAt),
      signedUploadedBy: row.signedUploadedBy,
      signed_uploaded_by: row.signedUploadedBy,
    }) ?? {
      content: row.content,
      status: row.status === 'finalized' ? 'finalized' : 'draft',
      storagePath: row.storagePath,
    }
  );
}

async function requireEngagement(ctx: AuthContext, appOrDbId: string) {
  const row = await getEngagementById(ctx, engagementDbId(appOrDbId));
  if (!row) throw new Error('Engagement not found or not permitted');
  return row;
}

export async function getBoardResolutionByEngagementId(
  ctx: AuthContext,
  appOrDbId: string,
): Promise<BoardResolutionDoc | null> {
  const engagement = await getEngagementById(ctx, engagementDbId(appOrDbId));
  if (!engagement) return null;

  const [row] = await db
    .select()
    .from(engagementBoardResolutions)
    .where(eq(engagementBoardResolutions.engagementId, engagement.id))
    .limit(1);

  if (!row) return null;
  const doc = mapRow(row);
  const uploaderId = row.signedUploadedBy?.trim();
  if (!uploaderId || !/^[0-9a-f-]{36}$/i.test(uploaderId)) return doc;
  // BR-02: who uploaded the signed copy. The engagement was read through `getEngagementById`
  // above, so only a reader of this engagement learns the uploader, and only the name.
  const [uploader] = await db
    .select({ name: profiles.name, email: profiles.email, role: profiles.role })
    .from(profiles)
    .where(eq(profiles.id, uploaderId))
    .limit(1);
  const name = signedUploaderDisplayName(ctx.role, uploader ?? null);
  return name ? { ...doc, signedUploadedByName: name } : doc;
}

/**
 * The name shown beside the signed copy (BR-02). Staff read the full name. The client reads a
 * client uploader's full name, the first name of a lead or manager, and an admin by role only,
 * as the holder chip does (BR-03, owner decision of 11 Nov).
 */
export function signedUploaderDisplayName(
  viewerRole: string | undefined,
  uploader: { name: string | null; email: string; role: string } | null,
): string | null {
  if (!uploader) return null;
  const full = uploader.name?.trim() || uploader.email.split('@')[0] || '';
  if (viewerRole !== 'client' || uploader.role === 'client') return full || null;
  if (isFirmWideAdmin(uploader.role)) return 'Admin';
  const first = (uploader.name ?? '').trim().split(/\s+/)[0] ?? '';
  return first && !first.includes('@') ? first : 'SBC';
}

export async function saveBoardResolutionDraft(
  ctx: AuthContext,
  appOrDbId: string,
  content: string,
  storagePath?: string | null,
  templateFingerprint?: string | null,
): Promise<BoardResolutionDoc> {
  if (ctx.role === 'client') {
    throw new Error('Clients may not edit board resolution drafts');
  }

  const engagement = await requireEngagement(ctx, appOrDbId);
  assertLeadMayEdit(ctx, checklistStateFromRow(engagement));
  const existing = await getBoardResolutionByEngagementId(ctx, engagement.id);
  if (existing?.status === 'finalized') {
    throw new Error('Board resolution is finalized');
  }

  const now = new Date();
  const values = {
    engagementId: engagement.id,
    content,
    status: 'draft' as const,
    draftedAt: now,
    storagePath: storagePath?.trim() || null,
    templateFingerprint: templateFingerprint?.trim() || null,
    updatedAt: now,
  };

  const [row] = await db
    .insert(engagementBoardResolutions)
    .values(values)
    .onConflictDoUpdate({
      target: engagementBoardResolutions.engagementId,
      set: {
        content: values.content,
        status: 'draft',
        draftedAt: values.draftedAt,
        storagePath: values.storagePath,
        templateFingerprint: values.templateFingerprint,
        updatedAt: values.updatedAt,
      },
    })
    .returning();

  return mapRow(row);
}

/**
 * While `pre-2` waits on the manager the lead cannot change the draft: the
 * manager must approve the document they read.
 */
export function assertLeadMayEdit(ctx: AuthContext, state: EngagementChecklistState): void {
  if (ctx.role === 'intern' && isLeadRequestPending(state[MANAGER_APPROVAL_STEP_ID])) {
    throw new Error(BOARD_RESOLUTION_WITH_MANAGER);
  }
}

/**
 * Lead: "Send for manager approval". The draft must exist as a file and the
 * generation checks must still pass (Part A submitted, nothing missing), so
 * the manager never approves a document built on stale or empty data.
 */
export async function requestBoardResolutionApproval(
  ctx: AuthContext,
  appOrDbId: string,
): Promise<EngagementChecklistState> {
  if (ctx.role !== 'intern') {
    throw new Error('Only the project lead may send the board resolution for approval');
  }
  const engagement = await requireEngagement(ctx, appOrDbId);
  const state = checklistStateFromRow(engagement);
  if (isLeadRequestPending(state[MANAGER_APPROVAL_STEP_ID])) {
    throw new Error(BOARD_RESOLUTION_WITH_MANAGER);
  }
  const doc = await getBoardResolutionByEngagementId(ctx, engagement.id);
  if (!doc || !doc.storagePath?.trim()) {
    throw new Error('board_resolution_not_generated');
  }
  if (doc.status === 'finalized') throw new Error('Board resolution is finalized');

  const { pre1 } = directorResponsesFromState(state);
  validateBoardResolutionGeneration({
    pre1,
    pre1State: state['pre-1'],
    engagement: toAppEngagement(engagement),
  });

  return patchChecklistItem(
    ctx,
    engagement.id,
    MANAGER_APPROVAL_STEP_ID,
    internLeadManagerRequestPatch(state[MANAGER_APPROVAL_STEP_ID]),
  );
}

export interface BoardResolutionApproval {
  boardResolution: BoardResolutionDoc;
  checklistState: EngagementChecklistState;
  /** True when this call is what finalized it (not a repeat click). */
  firstApproval: boolean;
}

/**
 * Manager / admin: "Approve and send to client" — the one pre-incorporation
 * approval. Finalizes the draft (which releases it to the client) and closes
 * `pre-2`. The Approvals inbox Accept and the step's button both land here.
 */
export async function approveBoardResolution(
  ctx: AuthContext,
  appOrDbId: string,
): Promise<BoardResolutionApproval> {
  if (!isFirmWideAdmin(ctx.role) && ctx.role !== 'manager') {
    throw new Error('Only the project manager or admin may approve the board resolution');
  }
  if (!holdsApprove(ctx)) throw new Error(NO_APPROVE_BOX);
  const engagement = await requireEngagement(ctx, appOrDbId);
  const state = checklistStateFromRow(engagement);
  const pre2 = state[MANAGER_APPROVAL_STEP_ID];
  if (!isLeadRequestPending(pre2)) {
    throw new Error('board_resolution_not_pending');
  }
  // Z3: nobody approves their own work, the super admin included.
  const own = selfApprovalReason(pre2, ctx.userId);
  if (own) throw new Error(own);
  // Checked before the draft is finalized, so a locked step is not left half approved.
  const lockMessage = staffStatusLockMessage(MANAGER_APPROVAL_STEP_ID, { status: 'completed' }, state);
  if (lockMessage) throw new ChecklistStepLockedError(lockMessage);

  const before = await getBoardResolutionByEngagementId(ctx, engagement.id);
  const boardResolution = await finalizeBoardResolution(ctx, engagement.id);
  const now = new Date().toISOString();
  const checklistState = await patchChecklistItem(ctx, engagement.id, MANAGER_APPROVAL_STEP_ID, {
    status: 'completed',
    completedOn: now.slice(0, 10),
    deliveredToClientAt: now,
    reviewStatus: 'accepted',
    reviewedAt: now,
    reviewedBy: ctx.userId,
    rejectionNote: undefined,
    responses: {
      boardResolutionSharedAt: pre2?.responses?.boardResolutionSharedAt?.trim() || now.slice(0, 10),
    },
  });
  return { boardResolution, checklistState, firstApproval: before?.status !== 'finalized' };
}

/** Rebuild storage for a finalized doc without changing status (corrupt-file repair). */
export async function repairBoardResolutionStorage(
  ctx: AuthContext,
  appOrDbId: string,
  content: string,
  storagePath: string,
  templateFingerprint?: string | null,
): Promise<BoardResolutionDoc> {
  if (ctx.role === 'client') {
    throw new Error('Clients may not repair board resolution storage');
  }

  const engagement = await requireEngagement(ctx, appOrDbId);
  const path = storagePath.trim();
  if (!path) throw new Error('storage_path required for repair');

  const [row] = await db
    .update(engagementBoardResolutions)
    .set({
      content,
      storagePath: path,
      templateFingerprint: templateFingerprint?.trim() || null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(engagementBoardResolutions.engagementId, engagement.id),
        eq(engagementBoardResolutions.status, 'finalized'),
      ),
    )
    .returning();

  if (!row) throw new Error('Finalized board resolution not found');
  return mapRow(row);
}

/** Finalize draft → client-visible board resolution. */
async function finalizeBoardResolution(
  ctx: AuthContext,
  appOrDbId: string,
): Promise<BoardResolutionDoc> {
  if (ctx.role === 'client') {
    throw new Error('Clients may not finalize board resolutions');
  }

  const engagement = await requireEngagement(ctx, appOrDbId);
  const existing = await getBoardResolutionByEngagementId(ctx, engagement.id);
  if (!existing) {
    throw new Error('Board resolution draft not found — generate it first');
  }
  if (existing.status === 'finalized') {
    return existing;
  }
  if (!existing.storagePath?.trim() && !existing.content?.trim()) {
    throw new Error('Board resolution has no document content to finalize');
  }

  const now = new Date();
  const [row] = await db
    .update(engagementBoardResolutions)
    .set({
      status: 'finalized',
      finalizedAt: now,
      finalizedBy: ctx.userId,
      updatedAt: now,
    })
    .where(eq(engagementBoardResolutions.engagementId, engagement.id))
    .returning();

  if (!row) throw new Error('Board resolution not found');
  return mapRow(row);
}

/** Who may store the signed copy: the client, and staff since S-574 (never a developer). */
const SIGNED_UPLOAD_ROLES = new Set(['client', 'super_admin', 'admin', 'manager', 'intern']);

export async function setSignedBoardResolution(
  ctx: AuthContext,
  appOrDbId: string,
  signedStoragePath: string,
): Promise<BoardResolutionDoc> {
  if (!SIGNED_UPLOAD_ROLES.has(ctx.role)) {
    throw new Error('Only the client or staff may upload the signed board resolution');
  }
  const engagement = await requireEngagement(ctx, appOrDbId);
  const path = signedStoragePath.trim();
  if (!path) throw new Error('signed_storage_path required');

  const existing = await getBoardResolutionByEngagementId(ctx, engagement.id);
  if (!existing || existing.status !== 'finalized') {
    throw new Error('Board resolution is not finalized');
  }
  // BR-05: while the client's edited version is with the firm, the signed copy waits for the
  // final document the lead sends back.
  const edit = checklistStateFromRow(engagement)[MANAGER_APPROVAL_STEP_ID]?.brClientEdit;
  if (edit && edit.stage !== 'final' && edit.stage !== 'editing') {
    throw new Error('The edited board resolution is still with the firm. Upload the signed copy after the final version comes back.');
  }

  const now = new Date();
  const [row] = await db
    .update(engagementBoardResolutions)
    .set({
      signedStoragePath: path,
      signedUploadedAt: now,
      signedUploadedBy: ctx.userId,
      // A new copy starts the NOC receive checks again (R-52): the old ticks, the notary and
      // apostille stamps and a send back belonged to the copy it replaces. An accepted copy
      // stays accepted until staff look at the new one.
      receiveChecks: {},
      notarisedAt: null,
      notarisedBy: null,
      apostilledAt: null,
      apostilledBy: null,
      sentBackAt: null,
      sentBackBy: null,
      sentBackReason: null,
      updatedAt: now,
    })
    .where(eq(engagementBoardResolutions.engagementId, engagement.id))
    .returning();

  if (!row) throw new Error('Board resolution not found');
  return mapRow(row);
}

const SEND_ROLES = new Set(['super_admin', 'admin', 'manager', 'intern']);

/**
 * "Send to client" (S-573): staff record that the finalized board resolution went to the client
 * for signing. Staff only (a client never marks it); the engagement is read through
 * `getEngagementById`, which scopes by role, so a foreign engagement is "not found". Only a
 * finalized document can be sent. Sending again moves the date.
 */
export async function markBoardResolutionSentToClient(
  ctx: AuthContext,
  appOrDbId: string,
): Promise<BoardResolutionDoc> {
  if (!SEND_ROLES.has(ctx.role)) {
    throw new Error('Only staff may send the board resolution to the client');
  }
  const engagement = await requireEngagement(ctx, appOrDbId);
  const now = new Date();
  const [row] = await db
    .update(engagementBoardResolutions)
    .set({ sentToClientAt: now, sentToClientBy: ctx.userId, updatedAt: now })
    .where(
      and(
        eq(engagementBoardResolutions.engagementId, engagement.id),
        eq(engagementBoardResolutions.status, 'finalized'),
      ),
    )
    .returning();
  if (!row) throw new Error('Board resolution is not finalized');
  return mapRow(row);
}
