import 'server-only';

import { z } from 'zod';
import { findOpenFillCardDetails } from '@/db/repositories/ask-changesets';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { loadEngagement, oneRow, recheckOf, STAFF_ROLES, unavailable } from '../shared';
import { defineAction, type ActionContext } from '../types';

/**
 * Fill a client's incorporation steps from chat (SPEC Changes 6, item 2.4). It never fills anything
 * itself; it gets the fill card ready, and the person presses Fill now on that card (owner, 4 Dec 2026):
 *
 *   - a card in this chat already holds that client's checklist values: the answer points at it;
 *   - otherwise the files are missing, so `startFetchThenFill` reads the client's SharePoint folder
 *     first and the card it makes carries Fill now.
 *
 * Fill now types each step on screen and saves it as a draft; nothing is ever submitted.
 */
export const startInput = z.object({
  engagementId: z.string().min(1),
  /**
   * Kept so older cards still parse. The person picks "Check each page" or "Fill all" on the fill
   * card itself, and both type every page on screen.
   */
  mode: z.enum(['auto', 'manual']).default('manual'),
  /** The SharePoint folder searchClientFolder opened for this client, linked to the project when it has none. */
  folderName: z.string().trim().min(1).max(200).optional(),
});
export type StartInput = z.infer<typeof startInput>;

async function check(actx: ActionContext, input: StartInput) {
  const loaded = await loadEngagement(actx.auth, input.engagementId);
  if (!loaded) return { checked: unavailable(), companyName: null };
  const shown = `Get ${loaded.companyName}'s values ready to fill, from its card or its SharePoint folder; you press Fill now on the card, steps are saved as drafts, never submitted`;
  return { checked: recheckOf([{ rule: 'scope', ok: true }], { oldValue: '', value: input.mode, displayOld: '', displayNew: shown }), companyName: loaded.companyName, slug: loaded.row.slug };
}

/** The open card in this chat that holds this client's checklist values, if there is one. */
async function cardFor(actx: ActionContext, engagementId: string): Promise<string | null> {
  if (!actx.conversationId) return null;
  const card = await findOpenFillCardDetails(actx.auth, actx.conversationId, actx.now);
  return card && card.engagementId && engagementDbId(card.engagementId) === engagementDbId(engagementId) ? card.id : null;
}

/**
 * A project with no SharePoint link whose name does not match its folder would be fetched with no
 * files at all. When the agent already opened the folder by name, link that exact folder first.
 * Never replaces a link the project already has; a failure leaves the fetch to explain itself.
 */
async function linkFolderByName(actx: ActionContext, engagementId: string, folderName: string): Promise<void> {
  try {
    const { linkProjectFolder, listClientFolders, openClientsRoot, projectFolderLink } = await import('@/lib/sharepoint/client-folder');
    if (await projectFolderLink(actx.auth, engagementId)) return;
    const want = folderName.trim().toLowerCase();
    const folder = (await listClientFolders(await openClientsRoot(actx.auth))).find((f) => f.name.trim().toLowerCase() === want);
    if (folder) await linkProjectFolder(actx.auth, engagementId, folder.id);
  } catch (error) {
    console.warn('[ask-vcfo] fill.start could not link the SharePoint folder', error instanceof Error ? error.message.slice(0, 200) : error);
  }
}

export const fillStartAction = defineAction({
  name: 'fill.start',
  description:
    "Fill one client's incorporation checklist steps in the app from its documents. When this chat has no card of that client's values yet, its SharePoint folder is read first. Steps are saved as drafts and never submitted. Leave mode as manual. This only gets the fill card ready: the person presses Fill now on that card, which types each step on screen, so never tell the person anything was filled or saved. When searchClientFolder opened this client's folder, pass its folder name as folderName.",
  capability: "Fill a client's incorporation steps from its documents",
  input: startInput,
  tier: 'T1',
  // T1 since 4 Dec 2026: it only reads the folder and lays out a card; the person's Fill now on that card is the approval (owner: one click, not two).
  roles: STAFF_ROLES,
  async preview(actx, input) {
    const { checked, companyName } = await check(actx, input);
    return oneRow({
      title: `Fill ${companyName ?? 'this client'}`,
      tier: 'T2',
      engagementId: input.engagementId,
      action: 'fill.start',
      target: { engagementId: input.engagementId, mode: input.mode, ...(input.folderName ? { folderName: input.folderName } : {}) },
      label: 'Fill the steps',
      checked,
    });
  },
  recheck: async (actx, input) => (await check(actx, input)).checked,
  async execute(actx, input) {
    const { checked, companyName, slug } = await check(actx, input);
    if (!checked.canApply || !companyName) return { ok: false, error: checked.heldReason ?? 'This project is not available.' };
    // One path for every fill (owner, 4 Dec 2026): nothing is filled out of sight. A card that already
    // holds the values is left for the person to press Fill now, which types each step on screen.
    const changesetId = await cardFor(actx, input.engagementId);
    if (changesetId) return { ok: true, summary: `The card with ${companyName}'s values is in this chat. Press Fill now on the card to type them into each step; nothing is filled until then.` };
    if (input.folderName) await linkFolderByName(actx, input.engagementId, input.folderName);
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
    return { ok: true, summary: `${started.line} Nothing is filled yet: reading the folder takes a minute, then a card with the values appears in this chat with Fill now.` };
  },
});
