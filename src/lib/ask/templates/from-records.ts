import type { BlockOf } from '@/data/ask/blocks';
import { BOTH, STAFF_ONLY, clip, compactObject, defineTemplate, pipeParts, slotsFor, stepStateOf, toneOf, type TemplateContext } from './define';
import { hydrateInboxApprovals } from './from-approvals';
import { approvalsBlock, checklistBlock, deadlinesBlock, findRows, projectBrief, recordsBlock, type ToolRow } from './rows';

/**
 * Templates drawn from records. The model sends ids only; the title, status, colour, date and
 * link of every card come from the row a tool returned this turn. An id no tool returned is
 * dropped, and a block with nothing left is not drawn.
 */

const IDS = 'i = row ids only';

function rowsFor(ids: readonly string[] | undefined, ctx: TemplateContext) {
  return findRows(ids ?? [], ctx);
}

export const recordsTemplate = defineTemplate({
  id: 'records',
  description: 'A list of projects, tasks, steps or filings a tool returned, one card each.',
  format: `s = title, ${IDS}`,
  shells: STAFF_ONLY,
  slots: slotsFor('records', { i: true }),
  hydrate(slots, ctx) {
    const { rows, whole } = rowsFor(slots.i, ctx);
    return recordsBlock(rows, slots.s ?? whole?.title, whole?.total);
  },
});

export const approvalsTemplate = defineTemplate({
  id: 'approvals',
  description: 'What waits for an approval: the inbox from listApprovalsInbox, or steps from listPendingApprovals.',
  format: IDS,
  shells: STAFF_ONLY,
  slots: slotsFor('approvals', { i: true }),
  hydrate(slots, ctx) {
    // The one inbox when this turn read it (Phase 4); otherwise the step approvals as before.
    return hydrateInboxApprovals(slots, ctx) ?? approvalsBlock(rowsFor(slots.i, ctx).rows);
  },
});

/** A row the model wrote itself always holds a pipe, so a bare word is an id and nothing else. */
const isWritten = (item: string) => item.includes('|');

export const deadlinesTemplate = defineTemplate({
  id: 'deadlines',
  description: 'Due dates, soonest first. Use ids when a tool returned the rows.',
  format: `s = title, ${IDS}, or "label|date|tone|sub" each with dates copied from a tool or a source`,
  shells: BOTH,
  slots: slotsFor('deadlines', { i: true }),
  hydrate(slots, ctx) {
    const items: BlockOf<'deadlines'>['items'] = [];
    let title = slots.s;
    for (const raw of slots.i ?? []) {
      if (isWritten(raw)) {
        const [label, date, tone, sub] = pipeParts(raw);
        const shownLabel = clip(label, 120);
        const shownDate = clip(date, 40);
        if (shownLabel && shownDate) items.push(compactObject({ label: shownLabel, date: shownDate, tone: toneOf(tone), sub: clip(sub, 120) }));
        continue;
      }
      const { rows, whole } = findRows([raw], ctx);
      title ??= whole?.title;
      items.push(...(deadlinesBlock(rows)?.items ?? []));
    }
    return items.length > 0 ? compactObject({ type: 'deadlines' as const, title: clip(title, 80), items: items.slice(0, 12) }) : null;
  },
});

export const checklistTemplate = defineTemplate({
  id: 'checklist',
  description: 'Steps or documents with their state: done, now, next or missing.',
  format: `s = title, ${IDS}, or "label|state|note" each`,
  shells: BOTH,
  slots: slotsFor('checklist', { i: true }),
  hydrate(slots, ctx) {
    const items: BlockOf<'checklist'>['items'] = [];
    let title = slots.s;
    for (const raw of slots.i ?? []) {
      if (isWritten(raw)) {
        const [label, state, note] = pipeParts(raw);
        const shown = clip(label, 140);
        if (shown) items.push(compactObject({ label: shown, state: stepStateOf(state) ?? ('next' as const), note: clip(note, 120) }));
        continue;
      }
      const { rows, whole } = findRows([raw], ctx);
      title ??= whole?.title;
      // A row with no state of its own, such as a task, is an open item.
      const withState: ToolRow[] = rows.map((row) => ({ ...row, state: row.state ?? 'next' }));
      items.push(...(checklistBlock(withState)?.items ?? []));
    }
    return items.length > 0 ? compactObject({ type: 'checklist' as const, title: clip(title, 80), items: items.slice(0, 20) }) : null;
  },
});

export const clientBriefTemplate = defineTemplate({
  id: 'clientBrief',
  description: 'One client at a glance, from getProjectSummary: status, next step, facts and what is open.',
  format: 'i = [the engagementId getProjectSummary returned]',
  shells: STAFF_ONLY,
  slots: slotsFor('clientBrief'),
  hydrate(slots, ctx) {
    const wanted = slots.i?.[0]?.trim();
    const summaries = ctx.toolResults.filter((r) => r.name === 'getProjectSummary');
    const match = wanted
      ? summaries.findLast((r) => (r.result as { engagementId?: unknown } | null)?.engagementId === wanted)
      : summaries.at(-1);
    return match ? projectBrief(match.result, ctx) : null;
  },
});
