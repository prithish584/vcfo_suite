import { escapeHtml, sbcEmailLogoUrl } from '@/lib/email/email-layout';
import { SPECTRUM_EMAIL_FONTS } from '@/lib/email/spectrum-email-tokens';
import { siteUrl } from '@/lib/site-url';
import { exact, misEmailSubject, monthLong, pct } from './format';
import type { EmailRecipient, MisSnapshot, NoteCategory } from './model';
import { hexOf, REPORT } from './report/brand';
import { exportQuery, type MisCharts, type MisViews } from './views';

export { misEmailSubject };

/**
 * MIS — the monthly email (owner, 2 Dec 2026: "Concept C, dashboard snapshot"). Built from one
 * published version's snapshot, so what people receive is what was published. From the top: both
 * logos, the month and the client, a greeting with the sender's own message, one sentence of
 * headline figures, a picture of the one-page dashboard (page 1 of the PDF), three buttons, the
 * notes that need a decision in a soft orange block, the other CFO notes, and the signature.
 *
 * Everything except the picture is live text, so the email still reads when a mail app blocks
 * images. The layout is tables and inline styles, 680px wide, in the colours of the PDF and Excel
 * reports (`report/brand.ts`). Only accepted CFO notes are in a snapshot, so a draft can never reach
 * a client, and per-person salaries are never in the email.
 */

/** The `cid:` of the dashboard picture when it travels as an inline attachment. */
export const MIS_EMAIL_IMAGE_CID = 'mis-dashboard';

export type MisEmailLinks = { page: string; pdf: string; excel: string };

export type MisEmailInput = {
  senderName: string;
  /** The sender's own words, shown under the greeting. */
  message?: string;
  /** Who the greeting names: a first name, or nothing for "Dear all". */
  greetingName?: string | null;
  /** The share page and the two public downloads; without them the buttons and the picture's link are left out. */
  links?: MisEmailLinks | null;
  /** The picture's `src`: `cid:mis-dashboard` in a sent email, a data URI in the preview. Without it the picture block is left out. */
  imageSrc?: string | null;
  /** The two logos' addresses; the app's own public files unless given. */
  logos?: { sbc: string; vcfo: string };
};

export type BuiltMisEmail = { subject: string; html: string; text: string };

const SANS = SPECTRUM_EMAIL_FONTS.sans;
const C = {
  navy: hexOf(REPORT.navy),
  orange: hexOf(REPORT.orange),
  orangeSoft: hexOf(REPORT.orangeSoft),
  orangeInk: '#B4480B',
  ink: hexOf(REPORT.ink),
  ink2: '#34435C',
  muted: hexOf(REPORT.muted),
  line: '#E3E8EF',
  lineStrong: '#BCC7D8',
  stage: '#F1F4F9',
  canvas: '#E6EAF1',
  white: '#FFFFFF',
};
const CATEGORY: Record<NoteCategory, string> = { margin: 'Margin', lines: 'Service lines', customers: 'Customers', salaries: 'Salaries', cash: 'Cash', checks: 'Checks', tax: 'Tax', other: 'Other' };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The first name the greeting uses: the only To person's, when they have a name. Several people, or none named, are "all". */
export function misGreetingName(to: Array<Pick<EmailRecipient, 'name'>>): string | null {
  if (to.length !== 1) return null;
  const first = (to[0].name ?? '').trim().split(/\s+/)[0] ?? '';
  return first && !first.includes('@') ? first : null;
}

/**
 * The share page and the two public downloads of a month's link, on the app's public address
 * (`SITE_URL`). The downloads carry the sender's views, so the files draw what the picture shows.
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
  const margin = k.ebitdaPct === null || k.ebitdaPct === undefined ? '' : ` at a ${pct(k.ebitdaPct, 2)} margin`;
  return `EBITDA ${exact(k.ebitda)}${margin}${change}; cash and bank closed at ${exact(k.cashClosing)}.`;
}

const multiline = (text: string) => escapeHtml(text).replace(/\n/g, '<br />');
const table = (attrs = '') => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ${attrs}`;
const label = (text: string, colour: string, margin: string) =>
  `<p style="margin:${margin};font-family:${SANS};font-size:11.5px;line-height:16px;letter-spacing:0.12em;text-transform:uppercase;font-weight:700;color:${colour};">${escapeHtml(text)}</p>`;

function header(logos: { sbc: string; vcfo: string }): string {
  const img = (src: string, alt: string, height: number, width: number) =>
    `<img src="${escapeHtml(src)}" alt="${alt}" height="${height}" width="${width}" style="display:block;height:${height}px;width:auto;max-width:100%;border:0;outline:none;font-family:${SANS};font-size:15px;font-weight:700;color:${C.navy};" />`;
  return `<tr><td class="mis-pad" style="padding:22px 40px 18px;">
    ${table('width="100%" style="border-collapse:collapse;"')}<tr>
      <td align="left" valign="middle">${img(logos.sbc, 'SBC', 34, 115)}</td>
      <td align="right" valign="middle">${table('align="right" style="border-collapse:collapse;"')}<tr><td>${img(logos.vcfo, 'VCFO Suite', 26, 120)}</td></tr></table></td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:0;font-size:0;line-height:0;">
    ${table('width="100%" style="border-collapse:collapse;"')}<tr>
      <td width="120" height="3" bgcolor="${C.orange}" style="width:120px;height:3px;background-color:${C.orange};font-size:0;line-height:0;">&nbsp;</td>
      <td height="3" bgcolor="${C.navy}" style="height:3px;background-color:${C.navy};font-size:0;line-height:0;">&nbsp;</td>
    </tr></table>
  </td></tr>`;
}

function picture(s: MisSnapshot, imageSrc: string, link: string | undefined): string {
  const alt = escapeHtml(`Monthly MIS Dashboard, ${s.orgName}, ${monthLong(s.month)}`);
  const img = `<img src="${escapeHtml(imageSrc)}" alt="${alt}" width="622" style="display:block;width:100%;max-width:100%;height:auto;border:0;outline:none;font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted};" />`;
  const caption = link ? 'The one-page MIS dashboard, the same page as the PDF. Click the picture to open the interactive version.' : 'The one-page MIS dashboard, the same page as the PDF.';
  return `<tr><td class="mis-stage" bgcolor="${C.stage}" style="padding:28px 28px 16px;background-color:${C.stage};border-top:1px solid ${C.line};border-bottom:1px solid ${C.line};">
    ${table(`width="100%" style="border-collapse:separate;border:1px solid #D5DCE7;border-radius:8px;background-color:${C.white};box-shadow:0 14px 30px rgba(20,48,94,0.16),0 2px 5px rgba(20,48,94,0.08);"`)}<tr>
      <td style="padding:0;border-radius:8px;overflow:hidden;font-size:0;line-height:0;">${link ? `<a href="${escapeHtml(link)}" style="display:block;text-decoration:none;">${img}</a>` : img}</td>
    </tr></table>
    <p style="margin:14px 0 0;text-align:center;font-family:${SANS};font-size:12.5px;line-height:18px;color:${C.muted};">${caption}</p>
  </td></tr>`;
}

/** The three buttons. Each is a table cell with its own ground, so Outlook on Windows keeps the padding. */
function buttons(links: MisEmailLinks): string {
  const primary = `<td align="center" bgcolor="${C.orange}" style="background-color:${C.orange};border:1px solid ${C.orange};border-radius:6px;"><a href="${escapeHtml(links.page)}" style="display:block;padding:14px 24px;font-family:${SANS};font-size:15px;line-height:18px;font-weight:700;color:${C.white};text-decoration:none;white-space:nowrap;">Open interactive MIS &rsaquo;</a></td>`;
  const secondary = (text: string, href: string) =>
    `<td align="center" bgcolor="${C.white}" style="background-color:${C.white};border:1px solid ${C.lineStrong};border-radius:6px;"><a href="${escapeHtml(href)}" style="display:block;padding:14px 26px;font-family:${SANS};font-size:15px;line-height:18px;font-weight:500;color:${C.navy};text-decoration:none;white-space:nowrap;">${text}</a></td>`;
  return `<tr><td class="mis-pad" style="padding:24px 40px 0;">
    ${table('align="left" class="mis-btn-main" style="border-collapse:separate;margin:0 10px 10px 0;"')}<tr>${primary}</tr></table>
    ${table('align="left" class="mis-btn-files" style="border-collapse:separate;margin:0 0 10px;"')}<tr>${secondary('PDF', links.pdf)}<td class="mis-btn-gap" width="10" style="width:10px;font-size:0;line-height:0;">&nbsp;</td>${secondary('Excel', links.excel)}</tr></table>
  </td></tr>`;
}

function decisions(notes: MisSnapshot['notes']): string {
  if (!notes.length) return '';
  const paras = notes.map((n, i) => `<p style="margin:${i ? 10 : 0}px 0 0;font-family:${SANS};font-size:16px;line-height:24px;color:${C.ink};">${multiline(n.text)}</p>`).join('');
  return `<tr><td class="mis-pad" style="padding:16px 40px 0;">
    ${table('width="100%" style="border-collapse:separate;"')}<tr>
      <td bgcolor="${C.orangeSoft}" style="padding:18px 22px;background-color:${C.orangeSoft};border-left:4px solid ${C.orange};border-radius:0 8px 8px 0;">
        ${label('Needs your decision', C.orangeInk, '0 0 7px')}${paras}
      </td>
    </tr></table>
  </td></tr>`;
}

/** The other notes, two to a row on a wide screen and one under the other on a phone. */
function otherNotes(notes: MisSnapshot['notes']): string {
  if (!notes.length) return '';
  const cell = (n: MisSnapshot['notes'][number] | undefined, side: 'left' | 'right') => {
    const pad = side === 'left' ? '0 16px 18px 0' : '0 0 18px 16px';
    if (!n) return `<td class="mis-note-empty" width="50%" style="width:50%;font-size:0;line-height:0;">&nbsp;</td>`;
    return `<td class="mis-note" width="50%" valign="top" style="width:50%;padding:${pad};"><div style="border-top:2px solid ${C.navy};padding-top:12px;">
          <p style="margin:0 0 5px;font-family:${SANS};font-size:15px;line-height:20px;font-weight:700;color:${C.navy};">${escapeHtml(CATEGORY[n.category] ?? 'Other')}</p>
          <p style="margin:0;font-family:${SANS};font-size:14.5px;line-height:22px;color:${C.ink2};">${multiline(n.text)}</p>
        </div></td>`;
  };
  const rows: string[] = [];
  for (let i = 0; i < notes.length; i += 2) rows.push(`<tr>${cell(notes[i], 'left')}${cell(notes[i + 1], 'right')}</tr>`);
  return `<tr><td class="mis-pad" style="padding:28px 40px 0;">
    ${label('CFO notes', C.muted, '0 0 12px')}
    ${table('width="100%" style="border-collapse:collapse;"')}${rows.join('')}</table>
  </td></tr>`;
}

export function buildMisEmail(s: MisSnapshot, opts: MisEmailInput): BuiltMisEmail {
  const subject = misEmailSubject(s);
  const month = monthLong(s.month);
  const greeting = `Dear ${opts.greetingName?.trim() || 'all'},`;
  const message = opts.message?.trim() ?? '';
  const headline = misHeadline(s);
  const notes = s.notes ?? [];
  const decide = notes.filter((n) => n.flag === 'needs_decision');
  const others = notes.filter((n) => n.flag !== 'needs_decision');
  const links = opts.links ?? null;
  const logos = opts.logos ?? { sbc: sbcEmailLogoUrl('light'), vcfo: `${siteUrl()}/client-portal/vcfo-logo-on-white.png` };

  const messageHtml = message
    ? message
        .split(/\n{2,}/)
        .map((para) => `<p style="margin:0 0 12px;font-family:${SANS};font-size:15px;line-height:23px;color:${C.ink2};">${multiline(para.trim())}</p>`)
        .join('')
    : '';
  const footer = `Prepared with VCFO Suite by SBC.${links ? ' The PDF and Excel carry the same figures as the interactive page.' : ''}`;

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light only" />
  <title>${escapeHtml(subject)}</title>
  <!--[if mso]>
  <noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
  <style>body,table,td,th,p,a,h1,span,div{font-family:${SPECTRUM_EMAIL_FONTS.outlook} !important;}</style>
  <![endif]-->
  <!--[if !mso]><!-->
  <link href="${escapeHtml(SPECTRUM_EMAIL_FONTS.googleHref)}" rel="stylesheet" />
  <!--<![endif]-->
  <style>
    :root{color-scheme:light only;}
    body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
    @media screen and (max-width:520px){
      .mis-outer{padding:0 !important;}
      .mis-card{border-radius:0 !important;}
      .mis-pad{padding-left:16px !important;padding-right:16px !important;}
      .mis-stage{padding:16px 16px 12px !important;}
      .mis-title{font-size:22px !important;line-height:28px !important;}
      .mis-lead{font-size:16px !important;line-height:25px !important;}
      .mis-btn-main,.mis-btn-files{width:100% !important;margin-right:0 !important;}
      .mis-btn-files td{width:49% !important;}
      .mis-btn-files td.mis-btn-gap{width:2% !important;}
      .mis-note{display:block !important;width:100% !important;padding:0 0 18px !important;}
      .mis-note-empty{display:none !important;}
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${C.canvas};font-family:${SANS};color:${C.ink};">
  ${table(`width="100%" bgcolor="${C.canvas}" style="background-color:${C.canvas};border-collapse:collapse;"`)}
    <tr>
      <td align="center" class="mis-outer" style="padding:24px 12px;">
        <!--[if mso]><table role="presentation" width="680" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        ${table(`width="100%" class="mis-card" bgcolor="${C.white}" style="max-width:680px;width:100%;background-color:${C.white};border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;"`)}
          ${header(logos)}
          <tr><td class="mis-pad" style="padding:30px 40px 28px;">
            <p style="margin:0;font-family:${SANS};font-size:11.5px;line-height:16px;letter-spacing:0.14em;text-transform:uppercase;font-weight:700;color:${C.orange};">Monthly MIS &nbsp;&middot;&nbsp; ${escapeHtml(month)}</p>
            <h1 class="mis-title" style="margin:8px 0 22px;font-family:${SANS};font-size:27px;line-height:33px;font-weight:700;letter-spacing:-0.01em;color:${C.navy};">${escapeHtml(s.orgName)}</h1>
            <p style="margin:0 0 8px;font-family:${SANS};font-size:15px;line-height:22px;color:${C.muted};">${escapeHtml(greeting)}</p>
            ${messageHtml}
            <p class="mis-lead" style="margin:0;font-family:${SANS};font-size:18px;line-height:27px;color:${C.ink};">${escapeHtml(headline)}</p>
          </td></tr>
          ${opts.imageSrc ? picture(s, opts.imageSrc, links?.page) : ''}
          ${links ? buttons(links) : ''}
          ${decisions(decide)}
          ${otherNotes(others)}
          <tr><td class="mis-pad" style="padding:${others.length ? 14 : 32}px 40px 32px;">
            <p style="margin:0;font-family:${SANS};font-size:15px;line-height:22px;color:${C.muted};">Regards,</p>
            <p style="margin:6px 0 0;font-family:${SANS};font-size:15px;line-height:22px;font-weight:700;color:${C.ink};">${escapeHtml(opts.senderName)}</p>
          </td></tr>
          <tr><td class="mis-pad" bgcolor="${C.stage}" style="padding:16px 40px;background-color:${C.stage};border-top:1px solid ${C.line};font-family:${SANS};font-size:12px;line-height:18px;color:${C.muted};">${footer}</td></tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text: string[] = [`Monthly MIS - ${month}`, s.orgName, '', greeting, ''];
  if (message) text.push(message, '');
  text.push(headline, '');
  if (links) text.push(`Open the interactive MIS: ${links.page}`, `PDF: ${links.pdf}`, `Excel: ${links.excel}`, '');
  if (decide.length) text.push('NEEDS YOUR DECISION', ...decide.map((n) => `- ${n.text}`), '');
  if (others.length) text.push('CFO NOTES', ...others.map((n) => `${CATEGORY[n.category] ?? 'Other'}: ${n.text}`), '');
  text.push('Regards,', opts.senderName, '', footer);

  return { subject, html, text: text.join('\n') };
}
