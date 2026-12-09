import 'server-only';

import { z } from 'zod';
import { createTrackerImport, dryRunTrackerImport, TrackerImportError, type TrackerFileInput } from '@/db/repositories/compliance-imports';
import type { RowCheck } from '@/lib/ask/changeset/types';
import { isTrackerFileName } from '@/lib/onboarding/import/constants';
import { downloadTrackerFile, TrackerSourceError } from '@/lib/onboarding/import/sharepoint';
import { formatMonth } from '@/lib/onboarding/tracker/resolve';
import { copyAskAttachment, jsonTarget, loadEngagement, oneRow, recheckOf, STAFF_ROLES, unavailable } from '../shared';
import { defineAction, type ActionContext, type ActionRecheck, type ActionResult } from '../types';
import { projectOnboardingHref } from './status';

/**
 * `onboarding.importTracker` (client onboarding M3, T2): reads a client's monthly compliance
 * tracker, from a chat attachment or a SharePoint file, into a PREVIEW on the project's onboarding
 * page. It runs the same code as the page's upload (`createTrackerImport`). The card shows what the
 * preview would hold before anything is stored. It never publishes: marking filings filed stays on
 * the onboarding page, where a manager or admin reviews the rows first.
 */

const input = z
  .object({
    engagementId: z.string().min(1),
    /** A file the person attached in this chat. */
    attachmentId: z.string().uuid().optional(),
    /** Or a SharePoint file in the firm's client library, by its Graph ids. */
    driveId: z.string().trim().min(1).max(200).optional(),
    itemId: z.string().trim().min(1).max(200).optional(),
    /** The file name, shown on the card. */
    value: z.string(),
  })
  .refine((i) => Boolean(i.attachmentId) !== Boolean(i.driveId && i.itemId), { message: 'Give either a chat attachment or a SharePoint file.' });
type Input = z.infer<typeof input>;

async function readFile(actx: ActionContext, i: Input): Promise<TrackerFileInput | { error: string }> {
  try {
    if (i.attachmentId) {
      const file = await copyAskAttachment(actx, i.attachmentId);
      if (!file) return { error: 'The file is no longer available.' };
      if (!isTrackerFileName(file.fileName)) return { error: 'The tracker must be an .xlsx file.' };
      return { fileName: file.fileName, bytes: new Uint8Array(file.bytes) };
    }
    return await downloadTrackerFile(actx.auth, i.engagementId, { driveId: i.driveId!, itemId: i.itemId! });
  } catch (error) {
    if (error instanceof TrackerSourceError || error instanceof TrackerImportError) return { error: error.message };
    throw error;
  }
}

async function check(actx: ActionContext, i: Input): Promise<ActionRecheck> {
  const loaded = await loadEngagement(actx.auth, i.engagementId);
  if (!loaded) return unavailable();
  const checks: RowCheck[] = [{ rule: 'scope', ok: true }];
  const lines = [loaded.companyName];
  const file = await readFile(actx, i);
  if ('error' in file) {
    checks.push({ rule: 'file', ok: false, message: `Held: ${file.error}` });
  } else {
    try {
      const summary = await dryRunTrackerImport(actx.auth, i.engagementId, file);
      checks.push({ rule: 'file', ok: true });
      const t = summary.totals;
      const read = summary.sheets.filter((s) => s.status === 'read').length;
      lines.push(`${read} month sheet${read === 1 ? '' : 's'}, ${t.rows} rows`);
      lines.push(`tracking from ${formatMonth(summary.trackFrom)}`);
      lines.push(`${t.withFiledDate} filing${t.withFiledDate === 1 ? '' : 's'} to mark filed after a manager publishes`);
      if (summary.unmapped.length) lines.push(`${summary.unmapped.length} kind${summary.unmapped.length === 1 ? '' : 's'} of row to map`);
      if (t.conflict) lines.push(`${t.conflict} conflict${t.conflict === 1 ? '' : 's'}`);
    } catch (error) {
      if (!(error instanceof TrackerImportError)) throw error;
      checks.push({ rule: 'file', ok: false, message: `Held: ${error.message}` });
    }
  }
  return recheckOf(checks, { oldValue: '', value: i.value, displayOld: '', displayNew: `${i.value}: ${lines.join(' · ')} (preview only)` });
}

async function execute(actx: ActionContext, i: Input): Promise<ActionResult> {
  const loaded = await loadEngagement(actx.auth, i.engagementId);
  if (!loaded) return { ok: false, error: 'This project is not available.' };
  const file = await readFile(actx, i);
  if ('error' in file) return { ok: false, error: file.error };
  try {
    const view = await createTrackerImport(actx.auth, i.engagementId, file);
    const t = view.totals;
    return {
      ok: true,
      summary: `Read ${view.fileName} into a preview for ${loaded.companyName}: ${t?.rows ?? 0} rows, ${t?.withFiledDate ?? 0} filings to mark filed. A manager or admin publishes it on the onboarding page.`,
      href: projectOnboardingHref(actx.auth.role, { engagementId: view.engagementId, slug: loaded.row.slug ?? null }),
    };
  } catch (error) {
    if (error instanceof TrackerImportError) return { ok: false, error: error.message };
    throw error;
  }
}

export const importTracker = defineAction({
  name: 'onboarding.importTracker',
  description:
    "Read a client's monthly compliance tracker (an .xlsx with one sheet per month and the columns Act/Compliance, Forms, Due Date, Filed Date, Remarks) into a preview on the project's onboarding page, from a chat attachment or a SharePoint file. Preview only: it does not mark any filing filed; a manager or admin publishes the preview on the onboarding page.",
  capability: "Read a client's compliance tracker into an onboarding preview (after you approve it; publishing stays on the page)",
  input,
  tier: 'T2',
  roles: STAFF_ROLES,
  async preview(actx, i) {
    const checked = await check(actx, i);
    const { value: _value, ...target } = i;
    return oneRow({
      title: 'Import compliance tracker (preview)',
      tier: 'T2',
      engagementId: i.engagementId,
      action: 'onboarding.importTracker',
      target: jsonTarget(target),
      label: `Tracker · ${i.value}`,
      checked,
      source: i.attachmentId ? { kind: 'attachment', attachmentId: i.attachmentId, fileName: i.value } : { kind: 'record', fileName: i.value },
    });
  },
  recheck: (actx, i) => check(actx, i),
  execute,
});
