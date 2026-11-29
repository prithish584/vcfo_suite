import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { createAskChangeset } from '@/db/repositories/ask-changesets';
import { changesetHash } from '@/lib/ask/changeset/hash';
import type { ChangesetDraft } from '@/lib/ask/changeset/types';

/** How long a review card made from a plain request stays open. */
export const CARD_DAYS = 7;

/**
 * Stores one review card from a plain request (the action picker and the agent controls share it):
 * the rows' hash binds the approval, and the card lapses after a week. Null when the client is out
 * of the person's scope.
 */
export async function saveRequestCard(ctx: AuthContext, draft: ChangesetDraft, conversationId: string | null, now: Date): Promise<string | null> {
  const contentHash = changesetHash(draft.rows.map((r) => ({ action: r.action, target: r.target, newValue: r.newValue })));
  return createAskChangeset(ctx, {
    draft,
    contentHash,
    conversationId,
    runId: null,
    expiresAt: new Date(now.getTime() + CARD_DAYS * 86_400_000),
  });
}
