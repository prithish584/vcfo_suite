import 'server-only';

import { and, count, desc, eq, gte, inArray, isNotNull, lte } from 'drizzle-orm';
import { db } from '@/db/client';
import { askConversations, askMessages } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope, AnswerOrigin } from '@/data/ask/schema';
import { linkAskChangesetMessage } from '@/db/repositories/ask-changesets';
import { getAskConversation, type AskMessageRow } from '@/db/repositories/ask-conversations';
import type { AskPath } from '@/lib/ask/paths';
import { maskIdentityNumbers } from '@/lib/ask/mask';

/**
 * ASK VCFO MESSAGES — owner-only, always through the parent conversation's
 * ownership check. Usage columns feed cost tracking and the rate limit.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AppendAskMessageInput {
  sender: 'user' | 'assistant';
  text: string;
  answer?: AnswerEnvelope | null;
  origin?: AnswerOrigin | null;
  guard?: unknown;
  retrievedChunkIds?: string[];
  /** Names + arguments only — callers must not pass tool results. */
  toolCalls?: Array<{ name: string; args: unknown }>;
  /** The memories that were in the prompt for this answer. */
  memoryIds?: string[];
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  cacheReadTokens?: number | null;
  cacheWriteTokens?: number | null;
  /** The route this answer took; null when the message stopped before a route was chosen. */
  path?: AskPath | null;
  latencyMs?: number | null;
}

export async function appendAskMessage(
  ctx: AuthContext,
  conversationId: string,
  input: AppendAskMessageInput,
): Promise<AskMessageRow | null> {
  const conversation = await getAskConversation(ctx, conversationId);
  if (!conversation) return null;

  const now = new Date();
  const [row] = await db
    .insert(askMessages)
    .values({
      conversationId: conversation.id,
      sender: input.sender,
      text: input.text,
      answer: input.answer ?? null,
      origin: input.origin ?? null,
      guard: input.guard ?? null,
      retrievedChunkIds: input.retrievedChunkIds ?? [],
      toolCalls: input.toolCalls ?? [],
      memoryIds: input.memoryIds ?? [],
      model: input.model ?? null,
      inputTokens: input.inputTokens ?? null,
      outputTokens: input.outputTokens ?? null,
      cacheReadTokens: input.cacheReadTokens ?? null,
      cacheWriteTokens: input.cacheWriteTokens ?? null,
      path: input.path ?? null,
      latencyMs: input.latencyMs ?? null,
      createdAt: now,
    })
    .returning();
  await db
    .update(askConversations)
    .set({ lastMessageAt: now })
    .where(eq(askConversations.id, conversation.id));
  // An answer that carries a review card: the card learns which message shows it.
  const changesetId = input.answer?.changesetId;
  if (row && changesetId && UUID.test(changesetId)) {
    await linkAskChangesetMessage(ctx, changesetId, row.id).catch((error) =>
      console.error('[ask-vcfo] card not linked to its message', error instanceof Error ? error.message : error),
    );
  }
  return row ?? null;
}

/** Owner-only single message (library save from a generated answer). */
export async function getAskMessage(
  ctx: AuthContext,
  messageId: string,
): Promise<(AskMessageRow & { engagementId: string | null }) | null> {
  const [row] = await db
    .select({ message: askMessages, engagementId: askConversations.engagementId })
    .from(askMessages)
    .innerJoin(askConversations, eq(askConversations.id, askMessages.conversationId))
    .where(and(eq(askMessages.id, messageId), eq(askConversations.profileId, ctx.userId)))
    .limit(1);
  return row ? { ...row.message, engagementId: row.engagementId } : null;
}

/**
 * Owner-only answer for the "Open as page" print view: the stored answer and the question asked
 * just before it. Null for an id that is not the caller's, is not an answer, or is not an id at all.
 * Only the person who owns the conversation can open it, the same rule as `getAskMessage`.
 */
export async function getAskAnswerForPage(
  ctx: AuthContext,
  messageId: string,
): Promise<{ answer: AnswerEnvelope; question: string | null; createdAt: Date; engagementId: string | null } | null> {
  if (!UUID.test(messageId)) return null;
  const message = await getAskMessage(ctx, messageId);
  if (!message || message.sender !== 'assistant' || !message.answer) return null;
  const [asked] = await db
    .select({ text: askMessages.text })
    .from(askMessages)
    .where(and(eq(askMessages.conversationId, message.conversationId), eq(askMessages.sender, 'user'), lte(askMessages.createdAt, message.createdAt)))
    .orderBy(desc(askMessages.createdAt))
    .limit(1);
  return { answer: message.answer as AnswerEnvelope, question: asked?.text ?? null, createdAt: message.createdAt, engagementId: message.engagementId };
}

/**
 * Model-backed answers the caller received since `since`. Deterministic and
 * reviewed-topic answers never record a model, so they count as zero.
 */
export async function countModelAnswersSince(ctx: AuthContext, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(askMessages)
    .innerJoin(askConversations, eq(askConversations.id, askMessages.conversationId))
    .where(
      and(
        eq(askConversations.profileId, ctx.userId),
        eq(askMessages.sender, 'assistant'),
        isNotNull(askMessages.model),
        inArray(askMessages.origin, ['generated', 'refusal']),
        gte(askMessages.createdAt, since),
      ),
    );
  return Number(row?.n ?? 0);
}

/** The most turns the agent is ever seeded with, whatever the caller asks for. */
const RECENT_TURNS_MAX = 20;

export interface RecentAskTurn {
  sender: 'user' | 'assistant';
  text: string;
  createdAt: Date;
}

/**
 * The last `limit` messages of the caller's own conversation, oldest first, with identity numbers
 * masked, so the agent can be seeded with the chat so far. Ownership is checked first through
 * `getAskConversation`; another person's conversation, or one that does not exist, gives an empty
 * list and no message query runs. The count is capped at 20.
 */
export async function listRecentAskMessages(
  ctx: AuthContext,
  conversationId: string,
  limit = 6,
): Promise<RecentAskTurn[]> {
  const take = Math.min(RECENT_TURNS_MAX, Math.floor(Number.isFinite(limit) ? limit : 0));
  if (take < 1) return [];
  const conversation = await getAskConversation(ctx, conversationId);
  if (!conversation) return [];
  const rows = await db
    .select({ sender: askMessages.sender, text: askMessages.text, createdAt: askMessages.createdAt })
    .from(askMessages)
    .where(eq(askMessages.conversationId, conversation.id))
    .orderBy(desc(askMessages.createdAt))
    .limit(take);
  return rows.reverse().map((row) => ({
    sender: row.sender === 'assistant' ? 'assistant' : 'user',
    text: maskIdentityNumbers(row.text ?? ''),
    createdAt: row.createdAt,
  }));
}
