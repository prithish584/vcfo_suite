import 'server-only';

import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { appendAskMessage } from '@/db/repositories/ask-messages';
import { listEngagements } from '@/db/repositories/engagements';
import { companiesNamed, lockEngagement } from '@/lib/ask/data-router/lock';
import type { DropFillAfter, DropState } from '@/lib/ask/drop/types';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { startSharepointDrop } from '@/lib/sharepoint/start-drop';
import { asksToFetch } from './intent';
import type { FillMode, FillScope } from './types';

/**
 * "Fetch Bonterra's data and put it in name application" in a chat with no open card: the client's
 * SharePoint folder is read first, through the same drop `sharepoint.fetch` starts, and the drop
 * remembers that a fill should follow. When the drop's finish step has the card ready, it says so
 * in the chat (`fillAfterDrop`), and the person presses Fill now on the card.
 */

export interface FetchThenFillStart {
  line: string;
  /** The drop run, so the chat shows its progress as for any SharePoint fetch. */
  runId?: string;
  /**
   * The client the message names is not among the person's clients and the agent loop is on: the
   * agent takes the request instead of the "I cannot find" line, which stays in `line` as a fallback.
   */
  handOver?: true;
}

/**
 * Starts the fetch for a fill request that found no card. Null when the message names no client or
 * folder to fetch, so the caller keeps its "no open card" answer.
 */
export async function startFetchThenFill(
  ctx: AuthContext,
  input: {
    message: string;
    conversationId: string | null;
    pagePath?: string;
    mode: FillMode;
    chip?: FillMode;
    scope: FillScope | null;
    /** Files the person attached to the message, read in the same fetch (PLAN M4). */
    attachmentIds?: readonly string[];
    /**
     * A fill request implies the fetch (the fill-everything build): with no client named, the
     * project on screen, or the person's only project, is read and filled.
     */
    implied?: boolean;
    /** The agent loop is on for this staff member, so an unknown client hands over (ask-general SPEC, Changes 1). */
    agentFallback?: boolean;
  },
): Promise<FetchThenFillStart | null> {
  if (ctx.role === 'client') return null;
  const wantsFetch = asksToFetch(input.message) || input.implied === true;
  const rows = (await listEngagements(ctx)).filter((row) => !row.deletedAt);
  const options = rows.map((row) => ({ id: row.id, slug: row.slug ?? null, companyName: row.companyName }));
  const named = companiesNamed(input.message, options);
  if (named.length === 0 && !wantsFetch) return null;
  // A message that only asks to fetch may mean the project on screen, as "fetch the folder" does.
  const lock = named.length > 0 ? lockEngagement({ message: input.message, engagements: options }) : lockEngagement({ message: input.message, pagePath: input.pagePath, engagements: options });
  if (lock.kind === 'choose') return { line: `More than one client matches: ${lock.options.map((o) => o.companyName).join(' and ')}. Which one should I fetch and fill?` };
  if (lock.kind !== 'locked') {
    if (!lock.mentioned) return null;
    const deadEnd = `I cannot find ${maskIdentityNumbers(lock.mentioned)} among your clients, so nothing was fetched.`;
    return input.agentFallback ? { line: deadEnd, handOver: true } : { line: deadEnd };
  }
  const engagement = lock.engagement;
  const fillAfter: DropFillAfter = { mode: input.mode, ...(input.chip && input.chip !== input.mode ? { chip: input.chip } : {}), ...(input.scope ? { scope: input.scope } : {}) };
  const started = await startSharepointDrop(ctx, {
    engagementId: engagement.id,
    conversationId: input.conversationId,
    message: input.message,
    projectPath: `/projects/${engagement.slug || engagement.id}`,
    fillAfter,
    ...(input.attachmentIds?.length ? { attachmentIds: input.attachmentIds } : {}),
    // A fill reads the whole folder, past the drop's 50 files (src/lib/upload-limits.ts).
    wholeFolder: true,
  });
  if (started.ok === false) return { line: `${started.message} Nothing was filled.` };
  const what = input.scope ? `${input.scope.label} into the app` : 'it into the app';
  const files = input.attachmentIds?.length ? ` with the ${input.attachmentIds.length === 1 ? 'file' : `${input.attachmentIds.length} files`} you attached` : '';
  return {
    line: `There was no card in this chat yet, so I am reading ${started.sources.includes(started.companyName) ? `${started.sources}${files}` : `${started.sources}${files} for ${started.companyName}`} first. When the card is ready, press Fill now on it to put ${what}.`,
    runId: started.runId,
  };
}

/**
 * The fill a fetch promised, once the drop's card is ready. It starts nothing (owner, 4 Dec 2026:
 * one path, every value typed in front of the person): it posts one chat line pointing at the card's
 * Fill now, or plainly why there is nothing to fill. Returns `runId: null`, or null when the drop
 * asked for no fill. Never throws, because the drop itself already finished.
 */
export async function fillAfterDrop(ctx: AuthContext, input: { conversationId: string | null; state: DropState }): Promise<{ runId: string | null } | null> {
  const after = input.state.fillAfter;
  if (!after || after.started) return null;
  const own = input.state.source?.engagementId;
  const group = input.state.groups.find((g) => g.engagementId === own) ?? input.state.groups[0];
  const line = group ? 'The card is ready. Press Fill now on the card.' : 'The folder gave me nothing to put on a card, so nothing was filled.';
  if (input.conversationId) {
    const answer: AnswerEnvelope = { line, citations: [], actions: [], origin: 'work', depth: 'normal' };
    await appendAskMessage(ctx, input.conversationId, { sender: 'assistant', text: line, answer, origin: 'work', path: 'fixed_workflow' }).catch((error) =>
      console.error('[ask-vcfo] fill after fetch message not written', error),
    );
  }
  return { runId: null };
}
