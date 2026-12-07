import { emailButton, emailColor, emailHeading, emailMuted, emailParagraph, escapeHtml, renderEmailDocument } from '@/lib/email/email-layout';
import { SPECTRUM_EMAIL_BORDER, SPECTRUM_EMAIL_FONTS, SPECTRUM_EMAIL_RADIUS } from '@/lib/email/spectrum-email-tokens';
import { siteUrl } from '@/lib/site-url';
import { exact, misEmailSubject, monthLong, pct } from './format';
import { lateEntriesNote, lateEntriesTitle, reportStatusLabel } from './close';
import type { MisLateEntries, MisSnapshot } from './model';
import { exportQuery, type MisCharts, type MisViews } from './views';

export { misEmailSubject };

/**
 * MIS — the monthly email (owner, 3 Dec 2026: design A, "Headline card"). Built from one published
 * version's snapshot, so what people receive is what was published. It sits in the app's shared
 * email shell (`renderEmailDocument`, SBC letterhead) and reads in ten seconds on a phone. From the
 * top: the SBC logo, "<Month Year> MIS · <Client>", one muted headline sentence, the sender's own
 * message when there is one, three tiles (Revenue, EBITDA, PAT, exact, negatives in red), at most
 * two notes that need a decision, the buttons (the full MIS, PDF, Excel) and one footer line.
 *
 * There is no picture in the body: everything is live text, so the email reads the same when a mail
 * app blocks images. Only accepted CFO notes are in a snapshot, so a draft can never reach a client,
 * and per-person salaries are never in the email.
 */

export type MisEmailLinks = { page: string; pdf: string; excel: string };

export type MisEmailInput = {
  /** The sender's own words, shown under the headline sentence. */
  message?: string;
  /** The share page and the two public downloads; without them the buttons are left out. */
  links?: MisEmailLinks | null;
  /** Whether the PDF or the Excel report travels with the email; the footer names "the attached files" only then. */
  attached?: boolean;
};

export type BuiltMisEmail = { subject: string; html: string; text: string };

/** The email shows this many decision notes; the rest are counted and left to the full MIS. */
export const MIS_EMAIL_MAX_DECISIONS = 2;

const SANS = SPECTRUM_EMAIL_FONTS.sans;
const RADIUS = SPECTRUM_EMAIL_RADIUS['radius-lg'];
const HAIRLINE = SPECTRUM_EMAIL_BORDER.hairline;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The share page and the two public downloads of a month's link, on the app's public address
 * (`SITE_URL`). The downloads carry the sender's views, so the files draw what their screen shows.
 */
export function misEmailLinks(token: string, views: MisViews, charts: Partial<MisCharts>, base = siteUrl()): MisEmailLinks {
  const t = encodeURIComponent(token);
  const query = exportQuery(views, charts);
  return { page: `${base}/mis/s/${t}`, pdf: `${base}/api/public/mis/${t}/export?kind=pdf&${query}`, excel: `${base}/api/public/mis/${t}/export?kind=report&${query}` };
}

/**
 * One sentence of headline figures, exact: "EBITDA ₹31,49,807 at a 59.56% margin, up 5.6% on
 * October; cash and bank closed at ₹2,18,38,225." The comparison is left out when the month before
 * is not known or its EBITDA was nil.
 */
export function misHeadline(s: MisSnapshot): string {
  const k = s.kpis;
  const before = k.previous?.ebitda;
  let change = '';
  if (before !== undefined && before !== null && Math.abs(before) >= 0.5) {
    const share = ((k.ebitda - before) / Math.abs(before)) * 100;
    const previousMonth = MONTH_NAMES[(Number(s.month.split('-')[1]) + 10) % 12];
    change = Math.abs(share) < 0.05 ? `, level with ${previousMonth}` : `, ${share > 0 ? 'up' : 'down'} ${Math.abs(share).toFixed(1)}% on ${previousMonth}`;
  }
  // A negative margin takes the same minus sign as the amounts (`exact`), not a hyphen.
  const margin = k.ebitdaPct === null || k.ebitdaPct === undefined ? '' : ` at a ${pct(k.ebitdaPct, 2).replace(/^-/, '−')} margin`;
  return `EBITDA ${exact(k.ebitda)}${margin}${change}; cash and bank closed at ${exact(k.cashClosing)}.`;
}

/** The email's title: "October 2026 MIS · <client>". */
export function misEmailTitle(s: Pick<MisSnapshot, 'month' | 'orgName'>): string {
  return `${monthLong(s.month)} MIS · ${s.orgName}`;
}

/** The three tiles' labels and exact amounts, in the order the email shows them. */
export function misEmailTiles(s: MisSnapshot): Array<{ label: string; amount: number; text: string }> {
  return [
    { label: 'Revenue', amount: s.kpis.revenue },
    { label: 'EBITDA', amount: s.kpis.ebitda },
    { label: 'PAT', amount: s.kpis.pat },
  ].map((t) => ({ ...t, text: exact(t.amount) }));
}

const multiline = (text: string) => escapeHtml(text).replace(/\n/g, '<br />');
const table = (attrs = '') => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ${attrs}`;
const negative = (n: number) => Number.isFinite(n) && Math.round(n * 100) < 0;

/** Three tiles in one row, one under the other on a narrow screen (`mis-tile` in `HEAD_CSS`). */
function tiles(s: MisSnapshot): string {
  const list = misEmailTiles(s);
  const cells = list
    .map((t, i) => {
      const pad = i === list.length - 1 ? '0' : '0 8px 0 0';
      const tone = negative(t.amount) ? { cls: 'sp-word-bad', colour: emailColor('danger') } : { cls: 'sp-ink', colour: emailColor('ink') };
      return `<td class="mis-tile" width="33%" valign="top" style="width:33%;padding:${pad};">
        ${table(`width="100%" class="sp-card" bgcolor="${emailColor('surface-raised')}" style="border-collapse:separate;background-color:${emailColor('surface-raised')};border:${HAIRLINE} solid ${emailColor('line')};border-radius:${RADIUS};"`)}<tr>
          <td style="padding:12px 14px 13px;">
            <p class="sp-muted" style="margin:0 0 4px;font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:0.08em;text-transform:uppercase;font-weight:600;color:${emailColor('ink-muted')};">${escapeHtml(t.label)}</p>
            <p class="${tone.cls}" style="margin:0;font-family:${SANS};font-size:19px;line-height:26px;font-weight:700;white-space:nowrap;color:${tone.colour};">${escapeHtml(t.text)}</p>
          </td>
        </tr></table>
      </td>`;
    })
    .join('');
  return `${table('width="100%" style="width:100%;margin:20px 0 0;border-collapse:collapse;"')}<tr>${cells}</tr></table>`;
}

/** "Needs your decision": each note in a soft red block with a red edge on the left (the owner's design A). */
function decisions(shown: MisSnapshot['notes'], more: number): string {
  if (!shown.length) return '';
  const blocks = shown
    .map(
      (n) => `${table('width="100%" style="width:100%;margin:0 0 8px;border-collapse:separate;"')}<tr>
        <td class="sp-tone-bad" bgcolor="${emailColor('danger-soft')}" style="padding:12px 16px;background-color:${emailColor('danger-soft')};border-left:3px solid ${emailColor('danger')};border-radius:0 ${RADIUS} ${RADIUS} 0;">
          <p class="sp-ink" style="margin:0;font-family:${SANS};font-size:15px;line-height:23px;color:${emailColor('ink')};">${multiline(n.text)}</p>
        </td>
      </tr></table>`,
    )
    .join('');
  return `${emailHeading('Needs your decision')}${blocks}${more ? `<p style="margin:0 0 8px;">${emailMuted(escapeHtml(moreLine(more)))}</p>` : ''}`;
}

const moreLine = (more: number) => (more === 1 ? 'One more note that needs a decision is in the full MIS.' : `${more} more notes that need a decision are in the full MIS.`);

function buttons(links: MisEmailLinks): string {
  return `<div style="margin:20px 0 0;">${emailButton('Open the full MIS', links.page, { size: 'lg', margin: '0 8px 8px 0' })}${emailButton('PDF', links.pdf, { variant: 'secondary', size: 'lg', margin: '0 8px 8px 0' })}${emailButton('Excel', links.excel, { variant: 'secondary', size: 'lg', margin: '0 0 8px 0' })}</div>`;
}

/** At most this many late entries are listed in the email; the files carry all of them. */
export const MIS_EMAIL_MAX_LATE = 5;

/** "Late entries for <month>": the biggest changes, then the net effect (owner, 7 Dec 2026). */
function lateBlock(late: MisLateEntries | null | undefined): string {
  if (!late?.items.length) return '';
  const shown = [...late.items].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, MIS_EMAIL_MAX_LATE);
  const signed = (n: number) => `${n > 0 ? '+' : ''}${exact(n)}`;
  const cell = (text: string, opts: { right?: boolean; bold?: boolean; bad?: boolean } = {}) =>
    `<td style="padding:6px 0;border-bottom:${HAIRLINE} solid ${emailColor('line')};font-family:${SANS};font-size:14px;line-height:20px;${opts.right ? 'text-align:right;white-space:nowrap;' : ''}${opts.bold ? 'font-weight:700;' : ''}color:${emailColor(opts.bad ? 'danger' : 'ink')};">${escapeHtml(text)}</td>`;
  const rows = shown.map((i) => `<tr>${cell(`${i.label} · ${i.group}`)}${cell(signed(i.change), { right: true, bad: i.change < 0 })}</tr>`).join('');
  const net = `<tr>${cell('Net effect on EBITDA', { bold: true })}${cell(signed(late.ebitda), { right: true, bold: true, bad: late.ebitda < 0 })}</tr>`;
  const more = late.items.length - shown.length;
  return `${emailHeading(lateEntriesTitle(late.month))}${table('width="100%" style="width:100%;border-collapse:collapse;"')}${rows}${net}</table>${emailMuted(escapeHtml(`${more ? `${more} more in the files. ` : ''}${lateEntriesNote(late)}`))}`;
}

/** On a phone the tiles stand one under the other, full width. */
const HEAD_CSS = '@media screen and (max-width:520px){.mis-tile{display:block !important;width:100% !important;padding:0 0 8px 0 !important;}}';

export function buildMisEmail(s: MisSnapshot, opts: MisEmailInput = {}): BuiltMisEmail {
  const subject = misEmailSubject(s);
  const title = misEmailTitle(s);
  const headline = misHeadline(s);
  const message = opts.message?.trim() ?? '';
  const decide = (s.notes ?? []).filter((n) => n.flag === 'needs_decision');
  const shown = decide.slice(0, MIS_EMAIL_MAX_DECISIONS);
  const more = decide.length - shown.length;
  const links = opts.links ?? null;
  const status = reportStatusLabel(s.month, s.report);
  const footer = `Sent by the MIS team via VCFO Suite. Figures are exact and match the ${opts.attached === false ? 'PDF and Excel downloads' : 'attached files'}.`;

  const messageHtml = message
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => emailParagraph(multiline(para)))
    .join('');
  const bodyHtml = [
    `<p class="sp-muted" style="margin:0 0 14px;font-family:${SANS};font-size:15px;line-height:23px;color:${emailColor('ink-muted')};">${escapeHtml(headline)}</p>`,
    messageHtml,
    status ? `<p style="margin:0 0 6px;">${emailMuted(escapeHtml(status))}</p>` : '',
    tiles(s),
    decisions(shown, more),
    lateBlock(s.lateEntries),
    links ? buttons(links) : '',
  ].join('\n');

  const html = renderEmailDocument({ brand: 'sbc', title, bodyHtml, footerNote: footer, headCss: HEAD_CSS });

  const text: string[] = [title, '', headline, ''];
  if (message) text.push(message, '');
  text.push(...misEmailTiles(s).map((t) => `${t.label}: ${t.text}`), '');
  if (status) text.splice(3, 0, status, '');
  if (s.lateEntries?.items.length) text.push(lateEntriesTitle(s.lateEntries.month).toUpperCase(), ...s.lateEntries.items.map((i) => `- ${i.label} (${i.group}): ${i.change > 0 ? '+' : ''}${exact(i.change)}`), `Net effect on EBITDA: ${exact(s.lateEntries.ebitda)}`, '');
  if (shown.length) text.push('NEEDS YOUR DECISION', ...shown.map((n) => `- ${n.text}`), ...(more ? [moreLine(more)] : []), '');
  if (links) text.push(`Open the full MIS: ${links.page}`, `PDF: ${links.pdf}`, `Excel: ${links.excel}`, '');
  text.push(footer);

  return { subject, html, text: text.join('\n') };
}
