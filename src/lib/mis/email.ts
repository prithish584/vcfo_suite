import { emailButton, emailColor, escapeHtml } from '@/lib/email/email-layout';
import { SPECTRUM_EMAIL_BORDER, SPECTRUM_EMAIL_FONTS, SPECTRUM_EMAIL_RADIUS } from '@/lib/email/spectrum-email-tokens';
import { siteUrl } from '@/lib/site-url';
import { BAND_COLOURS, BAND_LABELS } from './bands';
import { lateEntriesNote, lateEntriesTitle, reportStatusLabel } from './close';
import { MIS_EMAIL_FIGURE_LABELS, MIS_EMAIL_MAX_PICKED, resolveMisEmail, type MisEmailEdits } from './email-template';
import { exact, misEmailSubject, monthLong, pct } from './format';
import type { MisEmailFigure, MisLateEntries, MisSnapshot } from './model';
import { clientHealth } from './section-views';
import { exportQuery, type MisCharts, type MisViews } from './views';

export { misEmailSubject };

/**
 * MIS — the monthly email (owner, 10 Dec 2026: design B, "Navy hero", with an Edit email tab). Built
 * from one published version's snapshot, so what people receive is what was published. From the
 * top: a navy header with the white VCFO Suite logo, the month, the client's name and the headline
 * sentence; one to four figure tiles (Revenue, EBITDA and PAT unless the sender chose others), each
 * with its change on last month; then on white the greeting and the sender's message, the client
 * health line when chosen, the notes that need a decision, any late entries, the buttons (the full
 * MIS, PDF, Excel), the sign-off, and a navy footer line.
 *
 * The sender may change the text, choose the figures and the decision notes (`email-template.ts`),
 * but never type over an amount. Everything is live text; the only picture is the logo. Only
 * accepted CFO notes are in a snapshot, so a draft can never reach a client, and per-person salaries
 * are never in the email.
 */

export type MisEmailLinks = { page: string; pdf: string; excel: string };

export type MisEmailInput = {
  /** The sender's own words, shown under the greeting. */
  message?: string;
  /** The share page and the two public downloads; without them the buttons are left out. */
  links?: MisEmailLinks | null;
  /** Whether the PDF or the Excel report travels with the email; the footer names "the attached files" only then. */
  attached?: boolean;
  /** What the sender changed (greeting, sign-off, figures, sections, decision notes). Absent = the default email. */
  edits?: MisEmailEdits | null;
};

export type BuiltMisEmail = { subject: string; html: string; text: string };

/** Without the sender's choice, the email shows this many decision notes; the rest are counted and left to the full MIS. */
export const MIS_EMAIL_MAX_DECISIONS = 2;

/** The white VCFO Suite logo on the navy header (PNG, as Outlook cannot show WebP). Intrinsic 450×138. */
export const MIS_EMAIL_LOGO_PATH = '/vcfo-logo-email-dark.png';
const LOGO = { width: 150, height: 46 } as const;

const SANS = SPECTRUM_EMAIL_FONTS.sans;
const RADIUS = SPECTRUM_EMAIL_RADIUS['radius-lg'];
const HAIRLINE = SPECTRUM_EMAIL_BORDER.hairline;
const NAVY = emailColor('navy-fill');
/** Text on the navy header and footer: white, and a soft blue-grey for the quieter lines. */
const ON_NAVY = '#ffffff';
const ON_NAVY_SOFT = '#c9d3e1';
const ON_NAVY_FAINT = '#9fb0c6';
const PILL = '#24405f';
/** The edge of a decision note: the VCFO orange. */
const ORANGE = emailColor('highlight-bright');
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The share page and the two public downloads of a month's link, on the app's public address
 * (`SITE_URL`). The downloads carry the sender's views, so the files draw what their screen shows.
 */
export function misEmailLinks(token: string, views: MisViews, charts: Partial<MisCharts>, base = siteUrl()): MisEmailLinks {
  const t = encodeURIComponent(token);
  const query = exportQuery(views, charts);
  return { page: `${base}/mis/s/${t}`, pdf: `${base}/api/public/mis/${t}/export?kind=pdf&${query}`, excel: `${base}/api/public/mis/${t}/export?kind=report&${query}` };
}

/** The month before, as a 0–11 index. */
const previousIndex = (month: string) => (Number(month.split('-')[1]) + 10) % 12;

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
    const previousMonth = MONTH_NAMES[previousIndex(s.month)];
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

export type MisEmailTile = {
  key: MisEmailFigure;
  label: string;
  /** The amount (or the margin as a share) the tile shows; negative draws it in red. */
  amount: number | null;
  text: string;
  /** "▲ 4.1% on Oct", or null when last month is not known. */
  change: { text: string; up: boolean } | null;
};

const minus = (text: string) => text.replace(/^-/, '−');

/** The tiles' labels, exact amounts and changes on last month, in the order the sender chose. */
export function misEmailTiles(s: MisSnapshot, figures: MisEmailFigure[] = resolveMisEmail(null).figures): MisEmailTile[] {
  const k = s.kpis;
  const p = k.previous;
  const on = SHORT_MONTHS[previousIndex(s.month)];
  const amountOf: Record<MisEmailFigure, (x: NonNullable<typeof p> | typeof k) => number | null> = {
    revenue: (x) => x.revenue,
    ebitda: (x) => x.ebitda,
    ebitdaPct: (x) => x.ebitdaPct ?? null,
    pat: (x) => x.pat,
    cash: (x) => x.cashClosing,
  };
  return figures.map((key) => {
    const amount = amountOf[key](k);
    const before = p ? amountOf[key](p) : null;
    let change: MisEmailTile['change'] = null;
    if (amount !== null && before !== null && Number.isFinite(amount) && Number.isFinite(before)) {
      if (key === 'ebitdaPct') {
        // A margin changes in percentage points, not as a share of itself.
        const pts = (amount - before) * 100;
        if (Math.abs(pts) >= 0.005) change = { text: `${pts > 0 ? '▲' : '▼'} ${Math.abs(pts).toFixed(2)} pts on ${on}`, up: pts > 0 };
      } else if (Math.abs(before) >= 0.5) {
        const share = ((amount - before) / Math.abs(before)) * 100;
        if (Math.abs(share) >= 0.05) change = { text: `${share > 0 ? '▲' : '▼'} ${Math.abs(share).toFixed(1)}% on ${on}`, up: share > 0 };
      }
    }
    const text = key === 'ebitdaPct' ? minus(pct(amount, 2)) : exact(amount);
    return { key, label: MIS_EMAIL_FIGURE_LABELS[key], amount, text, change };
  });
}

/** The decision notes the email shows: the sender's picks with their wording, or the first two. */
export function misEmailDecisions(s: MisSnapshot, picks?: MisEmailEdits['decisions']): { shown: string[]; more: number } {
  const decide = (s.notes ?? []).filter((n) => n.flag === 'needs_decision');
  let shown: string[];
  if (picks) {
    const seen = new Set<number>();
    shown = picks
      .filter((d) => Number.isInteger(d.index) && d.index >= 0 && d.index < decide.length && !seen.has(d.index) && seen.add(d.index))
      .slice(0, MIS_EMAIL_MAX_PICKED)
      .map((d) => d.text?.trim() || decide[d.index].text);
  } else shown = decide.slice(0, MIS_EMAIL_MAX_DECISIONS).map((n) => n.text);
  return { shown, more: Math.max(0, decide.length - shown.length) };
}

const multiline = (text: string) => escapeHtml(text).replace(/\n/g, '<br />');
const table = (attrs = '') => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ${attrs}`;
const negative = (n: number | null) => n !== null && Number.isFinite(n) && Math.round(n * 10000) < 0;
const paragraphs = (text: string, style: string) =>
  text
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p class="sp-ink" style="${style}">${multiline(para)}</p>`)
    .join('');
const heading = (text: string) => `<p class="sp-ink" style="margin:24px 0 10px;font-family:${SANS};font-size:15px;line-height:20px;font-weight:700;color:${emailColor('ink')};">${escapeHtml(text)}</p>`;
const muted = (text: string) => `<p class="sp-muted" style="margin:0 0 8px;font-family:${SANS};font-size:13px;line-height:18px;color:${emailColor('ink-muted')};">${escapeHtml(text)}</p>`;

/** The tiles in one row, one under the other on a narrow screen (`mis-tile` in `HEAD_CSS`). */
function tilesHtml(list: MisEmailTile[], showChange: boolean): string {
  const width = Math.floor(100 / list.length);
  // Four tiles share 536px, so they get less padding and a smaller amount.
  const dense = list.length >= 4;
  const cells = list
    .map((t, i) => {
      const pad = i === list.length - 1 ? '0' : '0 8px 0 0';
      const tone = negative(t.amount) ? { cls: 'sp-word-bad', colour: emailColor('danger') } : { cls: 'sp-ink', colour: emailColor('ink') };
      const change =
        showChange && t.change
          ? `<p class="mis-change" style="margin:4px 0 0;font-family:${SANS};font-size:${dense ? 11.5 : 12}px;line-height:16px;white-space:nowrap;color:${emailColor(t.change.up ? 'positive' : 'danger')};">${escapeHtml(t.change.text)}</p>`
          : '';
      return `<td class="mis-tile" width="${width}%" valign="top" style="width:${width}%;padding:${pad};">
        ${table(`width="100%" class="sp-card" bgcolor="#ffffff" style="border-collapse:separate;background-color:#ffffff;border:${HAIRLINE} solid ${emailColor('line')};border-radius:${RADIUS};box-shadow:0 6px 16px rgba(10,37,64,0.08);"`)}<tr>
          <td style="padding:${dense ? '12px 11px 13px' : '13px 14px 14px'};">
            <p class="sp-muted" style="margin:0 0 2px;font-family:${SANS};font-size:12px;line-height:16px;font-weight:500;color:${emailColor('ink-muted')};">${escapeHtml(t.label)}</p>
            <p class="${tone.cls}" style="margin:0;font-family:${SANS};font-size:${dense ? 17 : 19}px;line-height:26px;font-weight:700;white-space:nowrap;color:${tone.colour};">${escapeHtml(t.text)}</p>
            ${change}
          </td>
        </tr></table>
      </td>`;
    })
    .join('');
  return `${table('width="100%" style="width:100%;border-collapse:collapse;"')}<tr>${cells}</tr></table>`;
}

/** "Client health · 15 clients by EBITDA margin": one bar in the band colours and the three counts. */
function healthHtml(h: NonNullable<ReturnType<typeof clientHealth>>): string {
  const total = h.good + h.average + h.bad;
  const parts = (['good', 'average', 'bad'] as const).filter((b) => h[b] > 0);
  const cells = parts
    .map((b) => `<td width="${Math.max(1, Math.round((h[b] / total) * 100))}%" bgcolor="#${BAND_COLOURS[b]}" style="height:10px;line-height:10px;font-size:0;background-color:#${BAND_COLOURS[b]};">&nbsp;</td>`)
    .join('');
  const key = (['good', 'average', 'bad'] as const)
    .map(
      (b) =>
        `<span style="display:inline-block;margin:0 14px 0 0;font-family:${SANS};font-size:13px;line-height:20px;color:${emailColor('ink')};"><span style="display:inline-block;width:8px;height:8px;margin:0 6px 1px 0;border-radius:4px;background-color:#${BAND_COLOURS[b]};vertical-align:middle;"></span>${escapeHtml(BAND_LABELS[b])} <strong>${h[b]}</strong></span>`,
    )
    .join('');
  return `${heading(`Client health · ${total} ${total === 1 ? 'client' : 'clients'} by EBITDA margin`)}${table('width="100%" style="width:100%;border-collapse:separate;border-radius:5px;overflow:hidden;"')}<tr>${cells}</tr></table><p style="margin:8px 0 0;">${key}</p>`;
}

/** "Needs your decision": each note in a white block with the VCFO orange edge on the left. */
function decisionsHtml(shown: string[], more: number): string {
  if (!shown.length) return '';
  const blocks = shown
    .map(
      (text) => `${table('width="100%" style="width:100%;margin:0 0 10px;border-collapse:separate;"')}<tr>
        <td style="padding:12px 14px;background-color:#ffffff;border:${HAIRLINE} solid ${emailColor('line')};border-left:3px solid ${ORANGE};border-radius:${RADIUS};">
          <p class="sp-ink" style="margin:0;font-family:${SANS};font-size:15px;line-height:22px;color:${emailColor('ink')};">${multiline(text)}</p>
        </td>
      </tr></table>`,
    )
    .join('');
  return `${heading('Needs your decision')}${blocks}${more ? muted(moreLine(more)) : ''}`;
}

const moreLine = (more: number) => (more === 1 ? 'One more note that needs a decision is in the full MIS.' : `${more} more notes that need a decision are in the full MIS.`);

function buttonsHtml(links: MisEmailLinks): string {
  return `<div style="margin:20px 0 0;">${emailButton('Open the full MIS', links.page, { size: 'lg', margin: '0 8px 8px 0' })}${emailButton('PDF', links.pdf, { variant: 'secondary', size: 'lg', margin: '0 8px 8px 0' })}${emailButton('Excel', links.excel, { variant: 'secondary', size: 'lg', margin: '0 0 8px 0' })}</div>`;
}

/** At most this many late entries are listed in the email; the files carry all of them. */
export const MIS_EMAIL_MAX_LATE = 5;

/** "Late entries for <month>": the biggest changes, then the net effect (owner, 7 Dec 2026). */
function lateHtml(late: MisLateEntries | null | undefined): string {
  if (!late?.items.length) return '';
  const shown = [...late.items].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, MIS_EMAIL_MAX_LATE);
  const signed = (n: number) => `${n > 0 ? '+' : ''}${exact(n)}`;
  const cell = (text: string, opts: { right?: boolean; bold?: boolean; bad?: boolean } = {}) =>
    `<td style="padding:6px 0;border-bottom:${HAIRLINE} solid ${emailColor('line')};font-family:${SANS};font-size:14px;line-height:20px;${opts.right ? 'text-align:right;white-space:nowrap;' : ''}${opts.bold ? 'font-weight:700;' : ''}color:${emailColor(opts.bad ? 'danger' : 'ink')};">${escapeHtml(text)}</td>`;
  const rows = shown.map((i) => `<tr>${cell(`${i.label} · ${i.group}`)}${cell(signed(i.change), { right: true, bad: i.change < 0 })}</tr>`).join('');
  const net = `<tr>${cell('Net effect on EBITDA', { bold: true })}${cell(signed(late.ebitda), { right: true, bold: true, bad: late.ebitda < 0 })}</tr>`;
  const more = late.items.length - shown.length;
  return `${heading(lateEntriesTitle(late.month))}${table('width="100%" style="width:100%;border-collapse:collapse;"')}${rows}${net}</table><div style="height:8px;line-height:8px;font-size:0;">&nbsp;</div>${muted(`${more ? `${more} more in the files. ` : ''}${lateEntriesNote(late)}`)}`;
}

/** On a phone the tiles stand one under the other, full width, and the side padding narrows. */
const HEAD_CSS =
  '@media screen and (max-width:520px){.mis-tile{display:block !important;width:100% !important;padding:0 0 8px 0 !important;}.mis-pad{padding-left:20px !important;padding-right:20px !important;}}';

function documentHtml(title: string, parts: { header: string; tiles: string; body: string; footer: string }): string {
  const pad = 'padding-left:32px;padding-right:32px;';
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(title)}</title>
  <!--[if mso]>
  <noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
  <style>body,table,td,th,p,a,h1,h2,h3,span,div,li{font-family:${SPECTRUM_EMAIL_FONTS.outlook} !important;}</style>
  <![endif]-->
  <!--[if !mso]><!-->
  <link href="${escapeHtml(SPECTRUM_EMAIL_FONTS.googleHref)}" rel="stylesheet" />
  <!--<![endif]-->
  <style>
    :root{color-scheme:light only;}
    body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
    ${HEAD_CSS}
  </style>
</head>
<body style="margin:0;padding:0;background-color:${emailColor('surface')};font-family:${SANS};color:${emailColor('ink')};">
  ${table(`width="100%" bgcolor="${emailColor('surface')}" style="background-color:${emailColor('surface')};border-collapse:collapse;"`)}<tr>
    <td align="center" style="padding:28px 12px;">
      <!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      ${table(`width="100%" bgcolor="#ffffff" style="max-width:600px;width:100%;background-color:#ffffff;border:${HAIRLINE} solid ${emailColor('line')};border-radius:12px;border-collapse:separate;border-spacing:0;overflow:hidden;"`)}
        <tr><td class="mis-pad" bgcolor="${NAVY}" style="${pad}padding-top:24px;padding-bottom:${parts.tiles ? '24px' : '28px'};background-color:${NAVY};border-radius:12px 12px 0 0;">${parts.header}</td></tr>
        ${parts.tiles ? `<tr><td class="mis-pad" bgcolor="#ffffff" style="${pad}padding-top:0;padding-bottom:0;background-color:#ffffff;background-image:linear-gradient(${NAVY} 0, ${NAVY} 36px, #ffffff 36px, #ffffff 100%);">${parts.tiles}</td></tr>` : ''}
        <tr><td class="mis-pad" style="${pad}padding-top:24px;padding-bottom:28px;font-family:${SANS};">${parts.body}</td></tr>
        <tr><td class="mis-pad" bgcolor="${NAVY}" style="${pad}padding-top:16px;padding-bottom:16px;background-color:${NAVY};border-radius:0 0 12px 12px;font-family:${SANS};font-size:12px;line-height:18px;color:${ON_NAVY_FAINT};">${parts.footer}</td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td>
  </tr></table>
</body>
</html>`;
}

export function buildMisEmail(s: MisSnapshot, opts: MisEmailInput = {}): BuiltMisEmail {
  const choice = resolveMisEmail(opts.edits);
  const subject = misEmailSubject(s);
  const title = misEmailTitle(s);
  const headline = misHeadline(s);
  const message = opts.message?.trim() ?? '';
  const greeting = choice.greeting.trim();
  const signOff = choice.signOff.trim();
  const tiles = misEmailTiles(s, choice.figures);
  const { shown, more } = misEmailDecisions(s, opts.edits?.decisions);
  const health = choice.showHealth ? clientHealth(s) : null;
  const links = opts.links ?? null;
  const status = reportStatusLabel(s.month, s.report);
  const footer = `Sent by the MIS team via VCFO Suite. Figures are exact and match the ${opts.attached === false ? 'PDF and Excel downloads' : 'attached files'}.`;
  const [year, month] = s.month.split('-');
  const monthPill = `${SHORT_MONTHS[Number(month) - 1]} ${year} MIS`;

  const logo = `<img src="${escapeHtml(`${siteUrl()}${MIS_EMAIL_LOGO_PATH}`)}" alt="VCFO Suite" width="${LOGO.width}" height="${LOGO.height}" style="display:block;width:${LOGO.width}px;height:${LOGO.height}px;border:0;outline:none;text-decoration:none;" />`;
  const header = `${table('width="100%" style="width:100%;border-collapse:collapse;"')}<tr>
      <td valign="middle">${logo}</td>
      <td valign="middle" align="right"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:${PILL};font-family:${SANS};font-size:12px;line-height:16px;color:${ON_NAVY};white-space:nowrap;">${escapeHtml(monthPill)}</span></td>
    </tr></table>
    <h1 style="margin:22px 0 0;font-family:${SANS};font-size:24px;line-height:32px;font-weight:700;color:${ON_NAVY};">${escapeHtml(s.orgName)}</h1>
    ${choice.showHeadline ? `<p style="margin:6px 0 0;font-family:${SANS};font-size:15px;line-height:22px;color:${ON_NAVY_SOFT};">${escapeHtml(headline)}</p>` : ''}
    ${status ? `<p style="margin:8px 0 0;font-family:${SANS};font-size:12px;line-height:16px;color:${ON_NAVY_FAINT};">${escapeHtml(status)}</p>` : ''}`;

  const textStyle = `margin:0 0 12px;font-family:${SANS};font-size:15px;line-height:22px;color:${emailColor('ink')};`;
  const body = [
    greeting ? `<p class="sp-ink" style="${textStyle}">${multiline(greeting)}</p>` : '',
    paragraphs(message, textStyle),
    health ? healthHtml(health) : '',
    decisionsHtml(shown, more),
    lateHtml(s.lateEntries),
    links ? buttonsHtml(links) : '',
    signOff ? `<p class="sp-ink" style="margin:20px 0 0;font-family:${SANS};font-size:15px;line-height:22px;color:${emailColor('ink')};">${multiline(signOff)}</p>` : '',
  ]
    .filter(Boolean)
    .join('\n');
  // An empty body still keeps the tiles clear of the footer.
  const html = documentHtml(title, { header, tiles: tilesHtml(tiles, choice.showChange), body: body || '&nbsp;', footer: escapeHtml(footer) });

  const text: string[] = [];
  if (greeting) text.push(greeting, '');
  text.push(title, '');
  if (choice.showHeadline) text.push(headline, '');
  if (status) text.push(status, '');
  if (message) text.push(message, '');
  text.push(...tiles.map((t) => `${t.label}: ${t.text}${choice.showChange && t.change ? ` (${t.change.text})` : ''}`), '');
  if (health) text.push(`Client health: ${BAND_LABELS.good} ${health.good}, ${BAND_LABELS.average} ${health.average}, ${BAND_LABELS.bad} ${health.bad}`, '');
  if (shown.length) text.push('NEEDS YOUR DECISION', ...shown.map((n) => `- ${n}`), ...(more ? [moreLine(more)] : []), '');
  if (s.lateEntries?.items.length) text.push(lateEntriesTitle(s.lateEntries.month).toUpperCase(), ...s.lateEntries.items.map((i) => `- ${i.label} (${i.group}): ${i.change > 0 ? '+' : ''}${exact(i.change)}`), `Net effect on EBITDA: ${exact(s.lateEntries.ebitda)}`, '');
  if (links) text.push(`Open the full MIS: ${links.page}`, `PDF: ${links.pdf}`, `Excel: ${links.excel}`, '');
  if (signOff) text.push(signOff, '');
  text.push(footer);

  return { subject, html, text: text.join('\n') };
}
