import type { BlockOf } from '@/data/ask/blocks';
import { BOTH, STAFF_ONLY, clip, clipLines, compactObject, defineTemplate, pipeParts, slotsFor, stepStateOf, toneOf, type CompactBlock, type TemplateContext } from './define';
import { AGENT_RUNS_TOOL, agentRunBlockFromView, agentRunViewsOf } from './from-agent-runs';
import { CONNECTOR_FINANCE_TEMPLATES, connectorFinanceBlock } from './from-connectors-finance';
import { blocksFromOpsToolResult, OPS_TOOL_TEMPLATES } from './from-connectors-ops';
import { budgetsTable, findRows, pulseKpis, sourcesBlock } from './rows';

/**
 * Templates the model fills with its own short strings: a paragraph, numbers, a table, a decision,
 * a ledger, an agent run, a draft and a list of sources. Rows are `label|value|tone` strings that
 * code splits, so the model never writes a nested object.
 */

export const textTemplate = defineTemplate({
  id: 'text',
  description: 'A short paragraph that follows a card.',
  format: 's = the text',
  shells: BOTH,
  slots: slotsFor('text', { s: true }),
  hydrate(slots) {
    const text = clip(slots.s, 600);
    return text ? { type: 'text', text } : null;
  },
});

export const kpisTemplate = defineTemplate({
  id: 'kpis',
  description: 'Up to six headline numbers.',
  format: 'i = "label|value|tone|sub" each, or ["getFirmPulse"] for the firm counts',
  shells: BOTH,
  slots: slotsFor('kpis', { i: true }),
  hydrate(slots, ctx) {
    const items: BlockOf<'kpis'>['items'] = [];
    for (const raw of slots.i ?? []) {
      if (raw.trim() === 'getFirmPulse') {
        const pulse = ctx.toolResults.findLast((r) => r.name === 'getFirmPulse');
        items.push(...(pulseKpis(pulse?.result)?.items ?? []));
        continue;
      }
      const [label, value, tone, sub] = pipeParts(raw);
      const shownLabel = clip(label, 40);
      const shownValue = clip(value, 24);
      if (!shownLabel || !shownValue) continue;
      items.push(compactObject({ label: shownLabel, value: shownValue, tone: toneOf(tone), sub: clip(sub, 60) }));
    }
    return items.length > 0 ? { type: 'kpis', items: items.slice(0, 6) } : null;
  },
});

const NUMBER_CELL = /^[₹$€£]?\s?-?[\d,]+(?:\.\d+)?\s?%?$/;

export const tableTemplate = defineTemplate({
  id: 'table',
  description: 'A small table, two to six columns.',
  format: 's = title, i[0] = "Col A|Col B", then one "cell|cell" string per row; a row that starts with "=" is the total row; or i = ["listBudgets"]',
  shells: BOTH,
  slots: slotsFor('table', { i: true }),
  hydrate(slots, ctx) {
    const lines = slots.i ?? [];
    if (lines.length === 1 && lines[0]!.trim() === 'listBudgets') {
      return budgetsTable(ctx.toolResults.findLast((r) => r.name === 'listBudgets')?.result);
    }
    const columns = pipeParts(lines[0] ?? '').map((c) => clip(c, 40)).filter((c): c is string => Boolean(c)).slice(0, 6);
    if (columns.length < 2) return null;
    // Every row has exactly as many cells as there are columns: extra cells are cut, missing ones are blank.
    const cells = (line: string) => {
      const parts = pipeParts(line).slice(0, columns.length);
      return columns.map((_, index) => clip(parts[index], 120) ?? '');
    };
    const rows: string[][] = [];
    let totalRow: string[] | undefined;
    for (const line of lines.slice(1)) {
      if (!line.trim()) continue;
      if (line.trim().startsWith('=')) totalRow = cells(line.trim().slice(1));
      else if (rows.length < 20) rows.push(cells(line));
    }
    const filled = rows.filter((row) => row.some(Boolean));
    if (filled.length === 0) return null;
    const numeric = columns.map((_, index) => index).filter((index) => filled.every((row) => row[index] === '' || NUMBER_CELL.test(row[index]!)) && filled.some((row) => row[index] !== ''));
    return compactObject({
      type: 'table' as const,
      title: clip(slots.s, 80),
      columns,
      rows: filled,
      totalRow: totalRow?.some(Boolean) ? totalRow : undefined,
      numeric: numeric.length > 0 ? numeric : undefined,
    });
  },
});

export const decisionTemplate = defineTemplate({
  id: 'decision',
  description: 'A call the firm or the client has to make, with what it turns on. Explain; never decide.',
  format: 's = the question to decide, i = one point each (up to 5)',
  shells: BOTH,
  slots: slotsFor('decision', { s: true, i: true }),
  hydrate(slots) {
    const title = clip(slots.s, 120);
    const points = (slots.i ?? []).map((p) => clip(p, 200)).filter((p): p is string => Boolean(p)).slice(0, 5);
    return title && points.length > 0 ? { type: 'decision', title, points } : null;
  },
});

/**
 * A ledger the model names by one connector tool (`["listZohoInvoices"]`): the card is drawn by code
 * from that tool's last result, so no amount is copied by the model.
 */
function ledgerFromTool(lines: readonly string[] | undefined, ctx: TemplateContext): BlockOf<'ledger'> | null {
  const name = lines?.length === 1 ? lines[0]!.trim() : '';
  const result = name ? ctx.toolResults.findLast((r) => r.name === name)?.result : undefined;
  if (result === undefined) return null;
  const block =
    CONNECTOR_FINANCE_TEMPLATES[name] === 'ledger'
      ? connectorFinanceBlock(name, result)
      : OPS_TOOL_TEMPLATES[name] === 'ledger'
        ? blocksFromOpsToolResult(name, {}, result, ctx.shell)?.[0]
        : null;
  return block?.type === 'ledger' ? block : null;
}

export const ledgerTemplate = defineTemplate({
  id: 'ledger',
  description: 'Amounts from the books, copied as a tool returned them. Never add them up yourself.',
  format: 's = title, i = "label|amount|sub|tone" each; "=label|amount" is the total; or i = [one ledger tool name, such as "listReceivablesOutstanding"]',
  shells: STAFF_ONLY,
  slots: slotsFor('ledger', { i: true }),
  hydrate(slots, ctx) {
    const fromTool = ledgerFromTool(slots.i, ctx);
    if (fromTool) return fromTool;
    const rows: BlockOf<'ledger'>['rows'] = [];
    let total: BlockOf<'ledger'>['total'];
    for (const raw of slots.i ?? []) {
      const line = raw.trim();
      const [label, amount, sub, tone] = pipeParts(line.startsWith('=') ? line.slice(1) : line);
      const shownLabel = clip(label, line.startsWith('=') ? 40 : 120);
      const shownAmount = clip(amount, 32);
      if (!shownLabel || !shownAmount) continue;
      if (line.startsWith('=')) total = { label: shownLabel, amount: shownAmount };
      else if (rows.length < 15) rows.push(compactObject({ label: shownLabel, amount: shownAmount, sub: clip(sub, 80), tone: toneOf(tone) }));
    }
    return rows.length > 0 ? compactObject({ type: 'ledger' as const, title: clip(slots.s, 80), rows, total }) : null;
  },
});

/**
 * The run the model meant, from this turn's `listAgentRuns` result: the run whose id it sent, else
 * the one whose agent (and company, when given) it named, else the only run read. Null when the tool
 * was not called or nothing matches, and the model's own slots are drawn instead.
 */
function realRunBlock(slots: CompactBlock, ctx: Pick<TemplateContext, 'toolResults' | 'shell'>): BlockOf<'agentRun'> | null {
  if (ctx.shell === 'client') return null;
  const call = [...ctx.toolResults].reverse().find((r) => r.name === AGENT_RUNS_TOOL);
  const views = call ? agentRunViewsOf(call.result) : [];
  if (views.length === 0) return null;
  const [agent, , , company] = pipeParts(slots.s ?? '').map((p) => (p ?? '').trim().toLowerCase());
  const byId = views.find((v) => (slots.i ?? []).includes(v.id));
  const named = views.filter((v) => agent && v.agentName.toLowerCase() === agent && (!company || (v.companyName ?? '').toLowerCase().includes(company)));
  const view = byId ?? (named.length === 1 ? named[0] : views.length === 1 ? views[0] : undefined);
  return view ? agentRunBlockFromView(view) : null;
}

export const agentRunTemplate = defineTemplate({
  id: 'agentRun',
  description: 'Where one agent run stands: its steps and what it waits for.',
  format: 's = "agent|status|tone|company|waiting for", i = "step|done|now|next|missing" as "label|state" each',
  shells: STAFF_ONLY,
  slots: slotsFor('agentRun', { s: true }),
  hydrate(slots, ctx) {
    // A run this turn read (listAgentRuns) is drawn from its own view, never from the model's words.
    const real = realRunBlock(slots, ctx);
    if (real) return real;
    const [agent, status, tone, company, waitingFor] = pipeParts(slots.s ?? '');
    const shownAgent = clip(agent, 80);
    const shownStatus = clip(status, 32);
    if (!shownAgent || !shownStatus) return null;
    const steps = (slots.i ?? []).flatMap((raw) => {
      const [label, state] = pipeParts(raw);
      const shown = clip(label, 100);
      return shown ? [{ label: shown, state: stepStateOf(state) ?? ('next' as const) }] : [];
    }).slice(0, 10);
    const done = steps.filter((step) => step.state === 'done').length;
    return compactObject({
      type: 'agentRun' as const,
      agent: shownAgent,
      company: clip(company, 160),
      status: shownStatus,
      tone: toneOf(tone),
      progress: steps.length > 0 ? done / steps.length : undefined,
      waitingFor: clip(waitingFor, 160),
      steps,
    });
  },
});

export const draftTemplate = defineTemplate({
  id: 'draft',
  description: 'A message drafted for the person to edit and send. The chat never sends it.',
  format: 's = "email|to|subject" or "whatsapp|to", i = one paragraph each',
  shells: STAFF_ONLY,
  slots: slotsFor('draft', { s: true, i: true }),
  hydrate(slots) {
    const [channel, to, ...subject] = pipeParts(slots.s ?? '');
    const kind = channel?.toLowerCase();
    if (kind !== 'email' && kind !== 'whatsapp') return null;
    const body = clipLines((slots.i ?? []).map((p) => p.trim()).filter(Boolean).join('\n\n'), 2000);
    if (!body) return null;
    // A subject may hold a pipe of its own, so everything after the second part belongs to it.
    return compactObject({ type: 'draft' as const, channel: kind, to: clip(to, 160), subject: kind === 'email' ? clip(subject.join(' | '), 200) : undefined, body });
  },
});

export const sourcesTemplate = defineTemplate({
  id: 'sources',
  description: 'The documents an answer was read from.',
  format: 'i = file names exactly as listVaultDocuments returned them, or "name|kind|page" each',
  shells: BOTH,
  slots: slotsFor('sources', { i: true }),
  hydrate(slots, ctx) {
    const items: BlockOf<'sources'>['items'] = [];
    for (const raw of slots.i ?? []) {
      const fromTool = sourcesBlock(findRows([raw], ctx).rows);
      if (fromTool) {
        items.push(...fromTool.items);
        continue;
      }
      // A written source needs its kind or page; a bare name no tool returned is an unknown id.
      const [name, kind, page] = pipeParts(raw);
      const shown = clip(name, 160);
      if (!shown || !raw.includes('|')) continue;
      items.push(compactObject({ name: shown, kind: clip(kind, 24), page: clip(page, 24) }));
    }
    return items.length > 0 ? { type: 'sources', items: items.slice(0, 10) } : null;
  },
});
