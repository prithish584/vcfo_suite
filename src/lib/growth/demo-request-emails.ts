import { googleCalendarLink, meetingIcs, type MeetingEvent } from '@/lib/board-meetings/calendar';
import { COLOR } from '@/lib/doc-kit/tokens';
import { emailMetaTable, emailParagraph, escapeHtml, renderEmailDocument, SBC_EMAIL_LOGO_LIGHT_PATH } from '@/lib/email/email-layout';
import { siteUrl } from '@/lib/site-url';
import type { CleanDemoRequest } from './demo-request';
import { DEMO_SLOT_MINUTES, istClock, istDayKey, istSlotLabel } from './demo-slots';

/**
 * The two "Book a demo" emails (17 Dec 2026), each as HTML plus plain text. Kept short on purpose.
 *
 * 1. The firm notice goes to every `DEMO_REQUEST_TO` address in the plain Spectrum shell. Reply-To
 *    is the person who asked. It lists the five answers, the demo time if one was picked, and
 *    links to Growth. With a time, the route attaches `demoIcs`.
 * 2. The confirmation goes to the person who asked, from "Team VCFO Suite". It copies the head of
 *    the MIS profitability report (`src/lib/mis/report/pdf.tsx`, doc-kit tokens): the SBC logo, a
 *    thin divider and the VCFO Suite logo on white, the title in navy with an orange rule, a navy
 *    band, the booked time in an orange-soft box, Roboto, and "Prepared with VCFO Suite by SBC"
 *    in the footer. With a time it says "Your demo is booked for …", carries `demoIcs`, and
 *    offers "Add to calendar" and "Change time"; without one it offers "Pick a time". Change time
 *    and Pick a time open the signed booking link (`demo-booking-link.ts`). Reply-To is
 *    `DEMO_CONFIRM_REPLY_TO` (default info@vcfosuite.com). Tables and inline styles only, 600 px
 *    wide, PNG logos by absolute URL, so Gmail and Outlook draw it the same.
 *
 * Everything the person typed is escaped.
 */

export const DEMO_CONFIRM_REPLY_TO_DEFAULT = 'info@vcfosuite.com';

/** The two logos of the MIS profitability report's head (`src/lib/doc-kit/assets.ts`), PNG for Outlook. */
export const DEMO_EMAIL_VCFO_LOGO_PATH = '/client-portal/vcfo-logo-on-white.png';
export const DEMO_EMAIL_SBC_LOGO_PATH = SBC_EMAIL_LOGO_LIGHT_PATH;

/** The Growth screen, where the request is listed. */
export function growthUrl(base: string = siteUrl()): string {
  return `${base.replace(/\/$/, '')}/app/super/growth`;
}

/** The answers as label and value, blanks left out. */
export function demoRequestRows(row: CleanDemoRequest, slotStart?: string | null): Array<{ label: string; value: string }> {
  const rows: Array<[string, string | null]> = [
    ['Name', row.name],
    ['Work email', row.email],
    ['Phone', row.phone],
    ['Company', row.company],
    ['Demo time', slotStart === undefined ? null : slotStart ? istSlotLabel(slotStart) : 'Not picked yet'],
    ['Message', row.message],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1])).map(([label, value]) => ({ label, value }));
}

/** The notice the firm gets for each request. */
export function demoNoticeEmail(
  row: CleanDemoRequest,
  opts: { baseUrl?: string; slotStart?: string | null; moved?: boolean } = {},
): { subject: string; text: string; html: string } {
  const who = row.company || row.name;
  const link = growthUrl(opts.baseUrl);
  const rows = demoRequestRows(row, opts.slotStart ?? null);
  const subject = opts.moved ? `Demo time changed: ${who}` : `New demo request: ${who}`;
  const title = opts.moved ? `${who} changed their demo time` : `New demo request from ${who}`;
  const text = [
    `${title}.`,
    '',
    ...rows.map((r) => `${r.label}: ${r.value}`),
    '',
    `Open in Growth: ${link}`,
    opts.slotStart ? 'The calendar invite is attached. Reply to this email to answer them.' : 'Reply to this email to answer them.',
  ].join('\n');
  const html = renderEmailDocument({
    eyebrow: 'Book a demo',
    title,
    bodyHtml: [
      emailMetaTable(rows),
      emailParagraph(opts.slotStart ? 'The calendar invite is attached. Reply to this email to answer them.' : 'Reply to this email to answer them.'),
    ].join(''),
    cta: { label: 'Open in Growth', href: link },
  });
  return { subject, text, html };
}

const SANS = "Roboto, 'Helvetica Neue', Arial, sans-serif";
const { navy: NAVY, navyMid: NAVY_MID, orange: ORANGE, orangeSoft: ORANGE_SOFT, ink: INK, muted: MUTED, line: LINE, page: PAGE } = COLOR;

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name.trim();
}

export type DemoConfirmationKind = 'booked' | 'moved' | 'pending' | 'cancelled';

/**
 * The confirmation the person who asked gets.
 * - `booked` / `moved`: a slot is set; "Your demo is booked for …" (or "moved to …") with a
 *   Change time button. The route attaches `demoIcs`.
 * - `pending`: they skipped the time; a Pick a time button.
 * - `cancelled`: the firm cleared their slot on Growth; a Pick a time button. The route attaches
 *   the cancelling `demoIcs`.
 */
export function demoConfirmationEmail(
  row: CleanDemoRequest,
  opts: { kind?: DemoConfirmationKind; slotStart?: string | null; bookingUrl: string; requestId?: string; replyTo?: string; baseUrl?: string },
): { subject: string; text: string; html: string } {
  const base = (opts.baseUrl ?? siteUrl()).replace(/\/$/, '');
  const replyTo = opts.replyTo ?? DEMO_CONFIRM_REPLY_TO_DEFAULT;
  const slot = opts.slotStart ?? null;
  const kind: DemoConfirmationKind = opts.kind ?? (slot ? 'booked' : 'pending');
  const when = slot ? istSlotLabel(slot) : '';
  const hi = `Hi ${firstName(row.name)},`;

  let subject: string;
  let lead: string;
  let lines: string[];
  let button: string;
  if ((kind === 'booked' || kind === 'moved') && slot) {
    subject = kind === 'moved' ? `Your VCFO Suite demo is moved to ${when}` : `Your VCFO Suite demo is booked: ${when}`;
    lead = kind === 'moved' ? `Your demo is moved to ${when}.` : `Your demo is booked for ${when}.`;
    lines = ['The calendar invite is attached, and we will send the meeting link before the call.', 'Reply to this email if anything changes.'];
    button = 'Change time';
  } else if (kind === 'cancelled') {
    subject = 'Your VCFO Suite demo time is cancelled';
    lead = 'We had to cancel the demo time you picked.';
    lines = ['Pick another time that suits you, or reply to this email and we will fix one.'];
    button = 'Pick a time';
  } else {
    subject = 'Your VCFO Suite demo request is in';
    lead = 'Thanks for asking for a VCFO Suite demo.';
    lines = ["Pick a time that suits you, or we'll email you within one working day to fix one.", 'Reply to this email if anything changes.'];
    button = 'Pick a time';
  }
  const footer = `Prepared with VCFO Suite by SBC · ${replyTo} · vcfosuite.com`;

  const event = slot && kind !== 'cancelled' ? demoEvent(opts.requestId ?? 'preview', row, slot, opts.bookingUrl) : null;
  const addToCalendar = event ? googleCalendarLink(event) : null;
  const title = kind === 'moved' ? 'Your demo is moved' : slot && kind === 'booked' ? 'Your demo is booked' : kind === 'cancelled' ? 'Your demo time is cancelled' : 'Your demo request is in';
  const text = [hi, '', lead, ...lines, '', ...(addToCalendar ? [`Add to calendar: ${addToCalendar}`] : []), `${button}: ${opts.bookingUrl}`, '', 'Team VCFO Suite', '', footer].join('\n');

  const p = (inner: string) => `<p style="margin:0 0 12px;font-family:${SANS};font-size:15px;line-height:23px;color:${INK};">${inner}</p>`;
  const slotBox =
    slot && (kind === 'booked' || kind === 'moved')
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px;border-collapse:separate;">
              <tr>
                <td bgcolor="${ORANGE_SOFT}" style="background-color:${ORANGE_SOFT};border-left:4px solid ${ORANGE};border-radius:6px;padding:14px 18px;">
                  <p style="margin:0;font-family:${SANS};font-size:12px;line-height:16px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${ORANGE};">${kind === 'moved' ? 'New time' : 'Demo time'}</p>
                  <p style="margin:4px 0 0;font-family:${SANS};font-size:18px;line-height:24px;font-weight:700;color:${NAVY};">${escapeHtml(when)}</p>
                  <p style="margin:2px 0 0;font-family:${SANS};font-size:13px;line-height:18px;color:${MUTED};">30 minutes · online · link to follow</p>
                </td>
              </tr>
            </table>`
      : p(escapeHtml(lead));
  const btn = (label: string, href: string, primary: boolean) =>
    `<td style="padding:0 10px 10px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td bgcolor="${primary ? ORANGE : '#ffffff'}" style="background-color:${primary ? ORANGE : '#ffffff'};border:1px solid ${primary ? ORANGE : NAVY};border-radius:6px;"><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 18px;font-family:${SANS};font-size:14px;line-height:20px;font-weight:700;color:${primary ? '#ffffff' : NAVY};text-decoration:none;">${escapeHtml(label)}</a></td></tr></table></td>`;
  const buttons = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 2px;border-collapse:collapse;"><tr>${
    addToCalendar ? btn('Add to calendar', addToCalendar, false) : ''
  }${btn(button, opts.bookingUrl, !addToCalendar)}</tr></table>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<title>${escapeHtml(subject)}</title>
<style>@import url('https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap');</style>
</head>
<body style="margin:0;padding:0;background-color:${PAGE};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(slot && kind !== 'cancelled' ? lead : lines[0]!)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background-color:${PAGE};border-collapse:collapse;">
  <tr>
    <td align="center" style="padding:28px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid ${LINE};border-radius:8px;border-collapse:separate;border-spacing:0;">
        <tr>
          <td style="padding:22px 28px 18px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
              <tr>
                <td valign="middle" style="width:100px;"><img src="${escapeHtml(base + DEMO_EMAIL_SBC_LOGO_PATH)}" alt="SBC" width="92" height="27" style="display:block;width:92px;height:auto;border:0;outline:none;text-decoration:none;" /></td>
                <td valign="middle" style="width:19px;"><div style="width:1px;height:30px;background-color:${LINE};margin:0 9px;"></div></td>
                <td valign="middle"><img src="${escapeHtml(base + DEMO_EMAIL_VCFO_LOGO_PATH)}" alt="VCFO Suite" width="112" height="34" style="display:block;width:112px;height:auto;border:0;outline:none;text-decoration:none;" /></td>
                <td valign="middle" align="right" style="padding-left:12px;">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right" style="border-collapse:collapse;"><tr><td style="border-left:2px solid ${ORANGE};padding:2px 0 2px 10px;">
                    <p style="margin:0;font-family:${SANS};font-size:13px;line-height:17px;font-weight:700;color:${NAVY};">Demo booking</p>
                    <p style="margin:1px 0 0;font-family:${SANS};font-size:11px;line-height:15px;color:${MUTED};">India time (IST)</p>
                  </td></tr></table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td bgcolor="${NAVY}" style="background-color:${NAVY};padding:11px 28px;">
            <p style="margin:0;font-family:${SANS};font-size:15px;line-height:20px;font-weight:700;color:#ffffff;">${escapeHtml(title)}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px 8px;">
            <p style="margin:0 0 14px;font-family:${SANS};font-size:16px;line-height:23px;font-weight:500;color:${NAVY_MID};">${escapeHtml(hi)}</p>
            ${slotBox}
            ${lines.map((l) => p(escapeHtml(l))).join('\n            ')}
            ${buttons}
            <p style="margin:18px 0 22px;font-family:${SANS};font-size:15px;line-height:22px;font-weight:700;color:${NAVY};">Team VCFO Suite</p>
          </td>
        </tr>
        <tr>
          <td style="padding:12px 28px 14px;border-top:1px solid ${LINE};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;"><tr>
              <td style="font-family:${SANS};font-size:11px;line-height:16px;color:${MUTED};">Prepared with VCFO Suite by SBC</td>
              <td align="right" style="font-family:${SANS};font-size:11px;line-height:16px;color:${MUTED};text-align:right;"><a href="mailto:${escapeHtml(replyTo)}" style="color:${MUTED};">${escapeHtml(replyTo)}</a> · <a href="https://vcfosuite.com" style="color:${MUTED};">vcfosuite.com</a></td>
            </tr></table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
  return { subject, text, html };
}

/** 24-hour IST "HH:MM" of a slot, for the invite. */
function istHhmm(iso: string): string {
  const t = new Date(Date.parse(iso) + 330 * 60_000);
  return `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
}

/** The demo as a calendar event: one UID per request, so a moved time updates the same event. */
function demoEvent(requestId: string, row: Pick<CleanDemoRequest, 'name' | 'company'>, slotStart: string, bookingUrl?: string, now: Date = new Date()): MeetingEvent {
  const who = row.company || row.name;
  return {
    uid: `demo-${requestId}@vcfosuite.com`,
    sequence: Math.max(0, Math.floor((now.getTime() - Date.UTC(2026, 0, 1)) / 1000)),
    date: istDayKey(slotStart),
    time: istHhmm(slotStart),
    durationMinutes: DEMO_SLOT_MINUTES,
    summary: `VCFO Suite demo · ${who}`,
    description: bookingUrl ? `VCFO Suite demo (${istClock(slotStart)} IST). Change the time: ${bookingUrl}` : `VCFO Suite demo (${istClock(slotStart)} IST).`,
    location: 'Online (link to follow)',
    url: bookingUrl ?? null,
  };
}

/**
 * The calendar invite for a demo slot. SEQUENCE rises with the send time, so a later invite
 * replaces an earlier one; `cancel` removes it.
 */
export function demoIcs(
  requestId: string,
  row: Pick<CleanDemoRequest, 'name' | 'company'>,
  slotStart: string,
  opts: { cancel?: boolean; bookingUrl?: string; now?: Date } = {},
): { filename: string; content: Uint8Array; contentType: string } {
  const now = opts.now ?? new Date();
  const ics = meetingIcs(demoEvent(requestId, row, slotStart, opts.bookingUrl, now), opts.cancel ? 'CANCEL' : 'PUBLISH', now);
  return { filename: 'vcfo-suite-demo.ics', content: new TextEncoder().encode(ics), contentType: 'text/calendar; charset=utf-8' };
}
