import { emailColor, emailLabel, emailParagraph, escapeHtml, renderEmailDocument } from '@/lib/email/email-layout';
import { SPECTRUM_EMAIL_FONTS } from '@/lib/email/spectrum-email-tokens';
import { monthLabel, pct, short } from './format';
import type { MisSnapshot, NoteCategory } from './model';

/**
 * MIS — the monthly email (docs/specs/mis/WIREFRAMES.md, sections 6 and 7). Built from one
 * published version's snapshot, so what people receive is what was published. Only accepted CFO
 * notes are in a snapshot, so a draft can never reach a client. Per-employee salaries are never in
 * the email; the "Salary detail" part is totals only.
 */

export type MisEmailParts = { kpis: boolean; lines: boolean; customers: boolean; notes: boolean; salary: boolean };
export const DEFAULT_EMAIL_PARTS: MisEmailParts = { kpis: true, lines: true, customers: true, notes: true, salary: false };

export type BuiltMisEmail = { subject: string; html: string; text: string };

const SANS = SPECTRUM_EMAIL_FONTS.sans;
const LAKH = (n: number) => (n / 1e5).toFixed(1);
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CATEGORY: Record<NoteCategory, string> = { margin: 'Margin', lines: 'Service lines', customers: 'Customers', salaries: 'Salaries', cash: 'Cash', checks: 'Checks', tax: 'Tax', other: 'Other' };

/** "Acme | MIS April 2026 | EBITDA ₹62.5 L". */
export function misEmailSubject(s: MisSnapshot): string {
  const [y, m] = s.month.split('-').map(Number);
  return `${s.orgName} | MIS ${FULL_MONTHS[(m || 1) - 1]} ${y} | EBITDA ${short(s.statement.ebitda)}`;
}

type Col = { label: string; num?: boolean };

function table(cols: Col[], rows: Array<{ cells: string[]; bold?: boolean; loss?: boolean }>): string {
  const ink = emailColor('ink');
  const line = emailColor('line');
  const head = cols
    .map((c) => `<th style="padding:6px 10px;border-bottom:1px solid ${line};font-family:${SANS};font-size:12px;line-height:16px;font-weight:600;color:${emailColor('ink-muted')};text-align:${c.num ? 'right' : 'left'};white-space:nowrap;">${escapeHtml(c.label)}</th>`)
    .join('');
  const body = rows
    .map(
      (r) =>
        `<tr>${r.cells
          .map(
            (cell, j) =>
              `<td style="padding:5px 10px;border-bottom:1px solid ${emailColor('line-soft')};font-family:${SANS};font-size:13px;line-height:18px;color:${r.loss && j > 0 ? emailColor('danger') : ink};font-weight:${r.bold ? 700 : 400};text-align:${cols[j]?.num ? 'right' : 'left'};font-variant-numeric:tabular-nums;white-space:nowrap;">${escapeHtml(cell)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');
  return `<div style="overflow-x:auto;margin:0 0 14px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;border:1px solid ${line};"><tr>${head}</tr>${body}</table></div>`;
}

function kpiTiles(s: MisSnapshot): string {
  const tiles = [
    ['Revenue', short(s.statement.revenue)],
    ['EBITDA', short(s.statement.ebitda)],
    ['EBITDA %', pct(s.statement.ebitdaPct)],
    ['Cash', short(s.statement.cashClosing)],
  ];
  const cells = tiles
    .map(
      ([label, value]) =>
        `<td style="padding:10px 12px;border:1px solid ${emailColor('line')};background:${emailColor('surface-sunken')};font-family:${SANS};"><div style="font-size:11px;line-height:16px;letter-spacing:0.06em;text-transform:uppercase;color:${emailColor('ink-muted')};font-weight:600;">${escapeHtml(label)}</div><div style="font-size:17px;line-height:24px;font-weight:700;color:${emailColor('ink')};font-variant-numeric:tabular-nums;">${escapeHtml(value)}</div></td>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 16px;"><tr>${cells}</tr></table>`;
}

function lineRows(s: MisSnapshot) {
  const st = s.statement;
  const rows = st.lines.map((l) => ({ cells: [l.name, LAKH(l.revenue), LAKH(l.ebitda), l.revenue ? pct(l.ebitdaPct) : '–'], loss: l.ebitda < 0 }));
  if (Math.abs(st.unallocatedOverheads) >= 0.5) rows.push({ cells: ['Corporate OH (not allocated)', '–', LAKH(-st.unallocatedOverheads), ''], loss: true });
  return [...rows, { cells: ['Total', LAKH(st.revenue), LAKH(st.ebitda), pct(st.ebitdaPct)], bold: true, loss: false }];
}

function topCustomers(s: MisSnapshot) {
  return (s.salary?.customers ?? []).filter((c) => c.kind === 'customer').slice(0, 5);
}

function orderedNotes(s: MisSnapshot) {
  return [...s.notes.filter((n) => n.flag === 'needs_decision'), ...s.notes.filter((n) => n.flag !== 'needs_decision')];
}

export function buildMisEmail(s: MisSnapshot, opts: { parts?: Partial<MisEmailParts>; message?: string; senderName: string; link?: string }): BuiltMisEmail {
  const parts = { ...DEFAULT_EMAIL_PARTS, ...opts.parts };
  const subject = misEmailSubject(s);
  const html: string[] = [];
  const text: string[] = [`${s.orgName} - Monthly MIS, ${monthLabel(s.month)}`, ''];

  if (opts.message?.trim()) {
    for (const para of opts.message.trim().split(/\n{2,}/)) html.push(emailParagraph(escapeHtml(para.trim()).replace(/\n/g, '<br />')));
    text.push(opts.message.trim(), '');
  }
  if (parts.kpis) {
    html.push(kpiTiles(s));
    text.push(`Revenue ${short(s.statement.revenue)} | EBITDA ${short(s.statement.ebitda)} | EBITDA % ${pct(s.statement.ebitdaPct)} | Cash ${short(s.statement.cashClosing)}`, '');
  }
  if (parts.lines && s.statement.lines.length) {
    const rows = lineRows(s);
    html.push(emailLabel('Service lines (₹ lakh)'), table([{ label: 'Line' }, { label: 'Revenue', num: true }, { label: 'EBITDA', num: true }, { label: 'EBITDA %', num: true }], rows));
    text.push('SERVICE LINES (Rs lakh)', ...rows.map((r) => r.cells.filter(Boolean).join('  ')), '');
  }
  const customers = topCustomers(s);
  if (parts.customers && customers.length) {
    html.push(emailLabel('Top customers by staff cost'), emailParagraph(escapeHtml(customers.map((c) => `${c.customer} ${short(c.cost)}`).join(' | '))));
    text.push('TOP CUSTOMERS BY STAFF COST', customers.map((c) => `${c.customer} ${short(c.cost)}`).join(' | '), '');
  }
  if (parts.salary && s.salary) {
    const sal = s.salary;
    const rows = [
      { cells: ['People', String(sal.employees)] },
      { cells: ['Gross salaries', short(sal.gross)] },
      { cells: ['Hours on customers', `${Math.round(sal.billableHours).toLocaleString('en-IN')} of ${Math.round(sal.hours).toLocaleString('en-IN')} h`] },
      { cells: ['Not on any customer', short(sal.unallocated)] },
    ];
    html.push(emailLabel('Salaries'), table([{ label: '' }, { label: '', num: true }], rows));
    text.push('SALARIES', ...rows.map((r) => r.cells.join(': ')), '');
  }
  const notes = orderedNotes(s);
  if (parts.notes && notes.length) {
    html.push(emailLabel('CFO notes'));
    text.push('CFO NOTES');
    for (const n of notes) {
      const tag = `${CATEGORY[n.category] ?? n.category}${n.flag === 'needs_decision' ? ' - needs your decision' : ''}`;
      html.push(emailParagraph(`<strong>${escapeHtml(tag)}.</strong> ${escapeHtml(n.text)}`));
      text.push(`${tag}: ${n.text}`);
    }
    text.push('');
  }
  text.push(`Regards,\n${opts.senderName}`);

  return {
    subject,
    html: renderEmailDocument({
      eyebrow: monthLabel(s.month),
      title: `${s.orgName} - Monthly MIS`,
      bodyHtml: html.join('\n'),
      cta: opts.link ? { label: 'Open the MIS', href: opts.link } : undefined,
      signatureHtml: emailParagraph(`Regards,<br />${escapeHtml(opts.senderName)}`),
      brand: 'sbc',
    }),
    text: text.join('\n'),
  };
}
