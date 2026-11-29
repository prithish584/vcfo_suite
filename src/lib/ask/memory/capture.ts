import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { proposeMemory } from '@/db/repositories/ask-memories';
import { draftFromEdit, draftFromVote, type MemoryDraft, type MemorySource } from './memory';

/**
 * The capture points of the learning loop. Each turns a correction into a `proposed` memory for a
 * firm admin to review. Capture is a side effect of somebody's real work, so it never throws: a
 * failure here must not stop an edit or a vote from being saved.
 */

const asText = (value: unknown): string => (value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value));

async function save(
  ctx: AuthContext,
  draft: MemoryDraft,
  source: MemorySource,
  where: { engagementId?: string | null; sourceMessageId?: string | null; sourceRowId?: string | null },
): Promise<string | null> {
  // A client's correction is their own data, not a lesson about how the chat should work.
  if (!draft.ok || ctx.role === 'client') return null;
  try {
    const saved = await proposeMemory(ctx, {
      kind: 'rule',
      scope: where.engagementId ? 'project' : 'firm',
      key: draft.key,
      value: draft.value,
      source,
      engagementId: where.engagementId,
      sourceMessageId: where.sourceMessageId,
      sourceRowId: where.sourceRowId,
    });
    return saved?.id ?? null;
  } catch (error) {
    console.error('[ask-memory] capture failed', error instanceof Error ? error.message : error);
    return null;
  }
}

/** A person changed a value the chat proposed on a review card. */
export function captureEdit(
  ctx: AuthContext,
  input: { rowId: string; label: string; modelValue: unknown; rightValue: unknown; sensitive: boolean; engagementId: string | null; messageId: string | null },
): Promise<string | null> {
  const draft = draftFromEdit({ label: input.label, modelValue: asText(input.modelValue), rightValue: asText(input.rightValue), sensitive: input.sensitive });
  return save(ctx, draft, 'edit', { engagementId: input.engagementId, sourceMessageId: input.messageId, sourceRowId: input.rowId });
}

/** A person gave an answer a thumbs down and said why. */
export function captureVote(
  ctx: AuthContext,
  input: { question: string; answer: string; reason: string; messageId: string | null; engagementId?: string | null },
): Promise<string | null> {
  return save(ctx, draftFromVote(input), 'vote', { engagementId: input.engagementId ?? null, sourceMessageId: input.messageId });
}
