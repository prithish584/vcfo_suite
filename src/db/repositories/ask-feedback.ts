import 'server-only';

import { and, desc, eq, gte, isNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { askAnswerFeedback, askConversations, askMessages } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { AskForbiddenError, assertAskRole } from '@/lib/ask/access';

/**
 * ASK VCFO ANSWER FEEDBACK (👍/👎).
 *
 * >>> ACCESS CONTROL (Path A) <<<
 * Written only for `ctx.userId`. A `messageId` is accepted only when that
 * message belongs to one of the caller's own conversations; otherwise it is
 * dropped (the vote is still kept with the question/answer text). The reason for
 * a down vote is added by the same person to their own vote, once. Reading votes
 * back is for firm admins only, and returns the text and no profile.
 */
export async function recordAnswerFeedback(
  ctx: AuthContext,
  input: { vote: 'up' | 'down'; messageId?: string | null; question?: string; answer?: string },
): Promise<{ id: string }> {
  let messageId: string | null = null;
  if (input.messageId && /^[0-9a-f-]{36}$/i.test(input.messageId)) {
    const [own] = await db
      .select({ id: askMessages.id })
      .from(askMessages)
      .innerJoin(askConversations, eq(askConversations.id, askMessages.conversationId))
      .where(and(eq(askMessages.id, input.messageId), eq(askConversations.profileId, ctx.userId)))
      .limit(1);
    messageId = own?.id ?? null;
  }
  const [row] = await db
    .insert(askAnswerFeedback)
    .values({
      profileId: ctx.userId,
      messageId,
      question: (input.question ?? '').slice(0, 2000),
      answer: (input.answer ?? '').slice(0, 4000),
      vote: input.vote,
    })
    .returning({ id: askAnswerFeedback.id });
  return { id: row!.id };
}

export interface FeedbackWithReason {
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
    .returning({ question: askAnswerFeedback.question, answer: askAnswerFeedback.answer, messageId: askAnswerFeedback.messageId });
  if (!row) return null;
  let engagementId: string | null = null;
  if (row.messageId) {
    const [conversation] = await db
      .select({ engagementId: askConversations.engagementId })
      .from(askMessages)
      .innerJoin(askConversations, eq(askConversations.id, askMessages.conversationId))
      .where(eq(askMessages.id, row.messageId))
      .limit(1);
    engagementId = conversation?.engagementId ?? null;
  }
  return { ...row, engagementId };
}

export interface DownVote {
  id: string;
  question: string;
  answer: string;
  reason: string | null;
  createdAt: Date;
}

/** The recent down votes, for the Teach page. Firm admins only; who voted is not returned. */
export async function listDownVotes(ctx: AuthContext, since: Date): Promise<DownVote[]> {
  assertAskRole(ctx);
  if (!isFirmWideAdmin(ctx.role)) throw new AskForbiddenError('Only firm admins read answer feedback');
  return db
    .select({ id: askAnswerFeedback.id, question: askAnswerFeedback.question, answer: askAnswerFeedback.answer, reason: askAnswerFeedback.reason, createdAt: askAnswerFeedback.createdAt })
    .from(askAnswerFeedback)
    .where(and(eq(askAnswerFeedback.vote, 'down'), gte(askAnswerFeedback.createdAt, since)))
    .orderBy(desc(askAnswerFeedback.createdAt))
    .limit(100);
}
