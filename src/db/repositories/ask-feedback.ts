import 'server-only';

import { and, desc, eq, isNull, ne, or, type SQL } from 'drizzle-orm';
import { db } from '@/db/client';
import { askAnswerFeedback, askConversations, askMessages, engagements } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { AskForbiddenError, assertAskRole } from '@/lib/ask/access';
import type { LikedAnswer } from '@/lib/ask/memory/examples';
import { assertEngagementAccess } from '@/db/repositories/engagements';

/**
 * ASK VCFO ANSWER FEEDBACK (👍/👎).
 *
 * >>> ACCESS CONTROL (Path A) <<<
 * Written only for `ctx.userId`. A `messageId` is accepted only when that
 * message belongs to one of the caller's own conversations; otherwise it is
 * dropped (the vote is still kept with the question/answer text). The reason for
 * a down vote is added by the same person to their own vote, once. Reading votes
 * back is for firm admins only, and returns the text and no profile.
 *
 * Each vote keeps the project of its conversation (`engagement_id`) and whether a client or staff
 * gave it (`audience`). A staff up vote can be shown to the model again as an example, but only
 * to staff, and a project's vote only in that project's chats (`listLikedForPrompt`). A client's
 * vote never guides an answer, and a client's prompt never holds an example.
 */
export async function recordAnswerFeedback(
  ctx: AuthContext,
  input: { vote: 'up' | 'down'; messageId?: string | null; question?: string; answer?: string },
): Promise<{ id: string }> {
  let messageId: string | null = null;
  let engagementId: string | null = null;
  if (input.messageId && /^[0-9a-f-]{36}$/i.test(input.messageId)) {
    const [own] = await db
      .select({ id: askMessages.id, engagementId: askConversations.engagementId })
      .from(askMessages)
      .innerJoin(askConversations, eq(askConversations.id, askMessages.conversationId))
      .where(and(eq(askMessages.id, input.messageId), eq(askConversations.profileId, ctx.userId)))
      .limit(1);
    messageId = own?.id ?? null;
    engagementId = own?.engagementId ?? null;
  }
  const [row] = await db
    .insert(askAnswerFeedback)
    .values({
      profileId: ctx.userId,
      messageId,
      engagementId,
      audience: ctx.role === 'client' ? 'client' : 'staff',
      question: (input.question ?? '').slice(0, 2000),
      answer: (input.answer ?? '').slice(0, 4000),
      vote: input.vote,
    })
    .returning({ id: askAnswerFeedback.id });
  return { id: row!.id };
}

export interface FeedbackWithReason {
  id: string;
  question: string;
  answer: string;
  messageId: string | null;
  engagementId: string | null;
}

/**
 * Adds why a down vote was given. Only the voter may add it, only to a down vote, and only once, so
 * the same vote cannot propose a memory twice. Returns what the learning loop needs, or null.
 */
export async function addFeedbackReason(ctx: AuthContext, id: string, reason: string): Promise<FeedbackWithReason | null> {
  const [row] = await db
    .update(askAnswerFeedback)
    .set({ reason: reason.trim().slice(0, 1000) })
    .where(and(eq(askAnswerFeedback.id, id), eq(askAnswerFeedback.profileId, ctx.userId), eq(askAnswerFeedback.vote, 'down'), isNull(askAnswerFeedback.reason)))
    .returning({ id: askAnswerFeedback.id, question: askAnswerFeedback.question, answer: askAnswerFeedback.answer, messageId: askAnswerFeedback.messageId, engagementId: askAnswerFeedback.engagementId });
  return row ?? null;
}

/** Links the voter's own vote to the rule it proposed, so the admin review shows one item, not two. */
export async function linkFeedbackMemory(ctx: AuthContext, id: string, memoryId: string): Promise<void> {
  await db
    .update(askAnswerFeedback)
    .set({ memoryId })
    .where(and(eq(askAnswerFeedback.id, id), eq(askAnswerFeedback.profileId, ctx.userId)));
}

/** How many staff up votes are read to pick examples from. Newest first. */
const LIKED_POOL = 200;

/**
 * The staff up votes that may guide this person's next answer, newest first. A client gets none.
 * In a project's chat: that project's votes and the votes with no project. Elsewhere: the votes
 * with no project only. A project the person cannot reach counts as no project. A vote an admin
 * dismissed is left out.
 */
export async function listLikedForPrompt(ctx: AuthContext, engagementId: string | null): Promise<LikedAnswer[]> {
  assertAskRole(ctx);
  if (ctx.role === 'client') return [];
  let project: string | null = null;
  if (engagementId) {
    const access = await assertEngagementAccess(ctx, engagementId);
    if (access.ok) project = access.dbId;
  }
  const scope: SQL = project ? or(isNull(askAnswerFeedback.engagementId), eq(askAnswerFeedback.engagementId, project))! : isNull(askAnswerFeedback.engagementId);
  return db
    .select({ id: askAnswerFeedback.id, question: askAnswerFeedback.question, answer: askAnswerFeedback.answer })
    .from(askAnswerFeedback)
    .where(and(eq(askAnswerFeedback.vote, 'up'), eq(askAnswerFeedback.audience, 'staff'), ne(askAnswerFeedback.reviewStatus, 'dismissed'), ne(askAnswerFeedback.answer, ''), scope))
    .orderBy(desc(askAnswerFeedback.createdAt))
    .limit(LIKED_POOL);
}

export type FeedbackReviewStatus = 'open' | 'ruled' | 'dismissed';

export interface FeedbackForReview {
  id: string;
  vote: 'up' | 'down';
  question: string;
  answer: string;
  reason: string | null;
  audience: 'staff' | 'client';
  engagementId: string | null;
  companyName: string | null;
  reviewStatus: FeedbackReviewStatus;
  memoryId: string | null;
  messageId: string | null;
  createdAt: Date;
}

function assertFeedbackReviewer(ctx: AuthContext): void {
  assertAskRole(ctx);
  if (!isFirmWideAdmin(ctx.role)) throw new AskForbiddenError('Only firm admins review answer feedback');
}

/**
 * The admin review list. `down` with `open`: the thumbs-down answers still to look at. `down` with
 * `done`: the ones that became a rule or were dismissed. `up`: the liked answers, with whether each
 * still guides answers. Firm admins only; who voted is never returned.
 */
export async function listFeedbackForReview(ctx: AuthContext, vote: 'up' | 'down', state: 'open' | 'done' | 'all'): Promise<FeedbackForReview[]> {
  assertFeedbackReviewer(ctx);
  const conditions: SQL[] = [eq(askAnswerFeedback.vote, vote)];
  if (state === 'open') conditions.push(eq(askAnswerFeedback.reviewStatus, 'open'));
  if (state === 'done') conditions.push(ne(askAnswerFeedback.reviewStatus, 'open'));
  const rows = await db
    .select({ row: askAnswerFeedback, companyName: engagements.companyName })
    .from(askAnswerFeedback)
    .leftJoin(engagements, eq(engagements.id, askAnswerFeedback.engagementId))
    .where(and(...conditions))
    .orderBy(desc(askAnswerFeedback.createdAt))
    .limit(200);
  return rows.map(({ row, companyName }) => ({
    id: row.id,
    vote: row.vote === 'up' ? 'up' : 'down',
    question: row.question,
    answer: row.answer,
    reason: row.reason,
    audience: row.audience === 'client' ? 'client' : 'staff',
    engagementId: row.engagementId,
    companyName: companyName ?? null,
    reviewStatus: (['open', 'ruled', 'dismissed'] as const).find((s) => s === row.reviewStatus) ?? 'open',
    memoryId: row.memoryId,
    messageId: row.messageId,
    createdAt: row.createdAt,
  }));
}

/** One vote for the review, by id. Firm admins only. */
export async function getFeedbackForReview(ctx: AuthContext, id: string): Promise<FeedbackForReview | null> {
  assertFeedbackReviewer(ctx);
  const [found] = await db
    .select({ row: askAnswerFeedback, companyName: engagements.companyName })
    .from(askAnswerFeedback)
    .leftJoin(engagements, eq(engagements.id, askAnswerFeedback.engagementId))
    .where(eq(askAnswerFeedback.id, id))
    .limit(1);
  if (!found) return null;
  const { row, companyName } = found;
  return {
    id: row.id,
    vote: row.vote === 'up' ? 'up' : 'down',
    question: row.question,
    answer: row.answer,
    reason: row.reason,
    audience: row.audience === 'client' ? 'client' : 'staff',
    engagementId: row.engagementId,
    companyName: companyName ?? null,
    reviewStatus: (['open', 'ruled', 'dismissed'] as const).find((s) => s === row.reviewStatus) ?? 'open',
    memoryId: row.memoryId,
    messageId: row.messageId,
    createdAt: row.createdAt,
  };
}

/**
 * Sets the review state of a vote. `ruled` takes the rule made from it. `dismissed` on an up vote
 * stops it from guiding answers; `open` puts it back. Firm admins only.
 */
export async function setFeedbackReview(ctx: AuthContext, id: string, status: FeedbackReviewStatus, memoryId?: string | null): Promise<boolean> {
  assertFeedbackReviewer(ctx);
  const rows = await db
    .update(askAnswerFeedback)
    .set({ reviewStatus: status, reviewedById: ctx.userId, reviewedAt: new Date(), ...(memoryId !== undefined ? { memoryId } : {}) })
    .where(eq(askAnswerFeedback.id, id))
    .returning({ id: askAnswerFeedback.id });
  return rows.length > 0;
}
