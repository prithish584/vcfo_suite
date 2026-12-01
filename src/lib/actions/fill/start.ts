import 'server-only';

import { z } from 'zod';
import { findOpenFillCardDetails } from '@/db/repositories/ask-changesets';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { loadEngagement, oneRow, recheckOf, STAFF_ROLES, unavailable } from '../shared';
import { defineAction, type ActionContext } from '../types';

/**
 * Fill a client's incorporation steps from chat, once the person accepts the card (SPEC Changes 6,
 * item 2.4). It starts the same fills the chat's fixed path starts:
 *
 *   - a card in this chat already holds that client's checklist values: `startFill` fills from it;
 *   - otherwise the files are missing, so `startFetchThenFill` reads the client's SharePoint folder
 *     first and fills from the card it makes.
 *
 * The fill itself saves each step as a draft and never submits one, exactly as on the fixed path.
 */
export const startInput = z.object({
  engagementId: z.string().min(1),
  /** Auto fills in the background; Manual walks the person through each page. Auto unless they asked. */
  mode: z.enum(['auto', 'manual']).default('auto'),
});
export type StartInput = z.infer<typeof startInput>;

const MODE_WORD = { auto: 'Auto', manual: 'Manual' } as const;

async function check(actx: ActionContext, input: StartInput) {
  const loaded = await loadEngagement(actx.auth, input.engagementId);
  if (!loaded) return { checked: unavailable(), companyName: null };
  const shown = `Fill ${loaded.companyName}'s incorporation steps (${MODE_WORD[input.mode]}), from its card or its SharePoint folder; steps are saved as drafts, never submitted`;
  return { checked: recheckOf([{ rule: 'scope', ok: true }], { oldValue: '', value: input.mode, displayOld: '', displayNew: shown }), companyName: loaded.companyName, slug: loaded.row.slug };
}

/** The open card in this chat that holds this client's checklist values, if there is one. */
async function cardFor(actx: ActionContext, engagementId: string): Promise<string | null> {
  if (!actx.conversationId) return null;
  const card = await findOpenFillCardDetails(actx.auth, actx.conversationId, actx.now);
  return card && card.engagementId && engagementDbId(card.engagementId) === engagementDbId(engagementId) ? card.id : null;
}

export const fillStartAction = defineAction({
  name: 'fill.start',
  description:
    "Fill one client's incorporation checklist steps in the app from its documents. When this chat has no card of that client's values yet, its SharePoint folder is read first. Steps are saved as drafts and never submitted. Use mode auto unless the person wants to watch each page.",
  capability: "Fill a client's incorporation steps from its documents",
  input: startInput,
  tier: 'T2',
  roles: STAFF_ROLES,
  async preview(actx, input) {
    const { checked, companyName } = await check(actx, input);
    return oneRow({
      title: `Fill ${companyName ?? 'this client'}`,
      tier: 'T2',
      engagementId: input.engagementId,
      action: 'fill.start',
      target: { engagementId: input.engagementId, mode: input.mode },
      label: 'Fill the steps',
      checked,
    });
  },
  recheck: async (actx, input) => (await check(actx, input)).checked,
  async execute(actx, input) {
    const { checked, companyName, slug } = await check(actx, input);
    if (!checked.canApply || !companyName) return { ok: false, error: checked.heldReason ?? 'This project is not available.' };
    const { FillRefused, fillStartedLine, startFill } = await import('@/lib/ask/fill/run');
    const changesetId = await cardFor(actx, input.engagementId);
    if (changesetId) {
      try {
        const started = await startFill(actx.auth, { changesetId, mode: input.mode, conversationId: actx.conversationId, everything: true });
        return { ok: true, summary: fillStartedLine(started) };
      } catch (error) {
        if (error instanceof FillRefused) return { ok: false, error: error.message };
        throw error;
      }
    }
    const { startFetchThenFill } = await import('@/lib/ask/fill/after-fetch');
    const started = await startFetchThenFill(actx.auth, {
      message: `Fetch ${companyName}'s documents and fill them into the app`,
      conversationId: actx.conversationId,
      pagePath: `/projects/${slug || input.engagementId}`,
      mode: input.mode,
      scope: null,
      implied: true,
    });
    if (!started || started.handOver || !started.runId) return { ok: false, error: started?.line ?? `I could not start reading ${companyName}'s folder.` };
    return { ok: true, summary: started.line };
  },
});
