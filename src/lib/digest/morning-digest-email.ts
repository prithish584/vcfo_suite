import { emailInk, emailLink, emailMuted, emailParagraph, escapeHtml, renderEmailDocument } from '@/lib/email/email-layout';
import { siteUrl } from '@/lib/site-url';
import { FIRM_TIME_ZONE } from '@/lib/notifications/quiet-hours';
import type { DigestEmailCopy } from '@/lib/digest/weekly-digest-email';

/**
 * The 9 AM morning digest email (owner answer Q10): one mail per address that lists the notices
 * quiet hours held overnight (8 PM to 8 AM India time). A pure builder; the job in
 * `src/jobs/morning-digest.ts` sends it through `sendEmail`. Returns null when nothing was held,
 * so nobody gets a mail that says nothing.
 */

export interface MorningDigestItem {
  title: string;
  summary?: string | null;
  heldAt: string;
  channel: 'email' | 'whatsapp';
}

/** Lines shown in one digest; the rest are counted ("and 4 more"). */
export const MORNING_DIGEST_LIMIT = 25;

function timeOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone: FIRM_TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(d)
    .replace(/\s/g, ' ')
    .toUpperCase();
}

export function buildMorningDigestEmail(items: MorningDigestItem[]): DigestEmailCopy | null {
  if (items.length === 0) return null;
  const shown = items.slice(0, MORNING_DIGEST_LIMIT);
  const more = items.length - shown.length;
  const count = `${items.length} update${items.length === 1 ? '' : 's'}`;
  const home = siteUrl();
  const intro = 'These updates came in between 8 PM and 8 AM. We held them so they would not disturb you at night.';
  const footerNote = 'The firm sends no reminders between 8 PM and 8 AM, except for an item that is due that same day.';

  const rows = shown
    .map((item) => {
      const when = timeOf(item.heldAt);
      const rest = [item.summary?.trim(), when].filter(Boolean).map((s) => escapeHtml(s!)).join(' · ');
      return `<li style="margin:0 0 6px;">${emailInk(escapeHtml(item.title))}${rest ? ` ${emailMuted(`· ${rest}`, 13)}` : ''}</li>`;
    })
    .join('');
  const moreLine = more > 0 ? `<li style="margin:0 0 6px;">${emailMuted(`and ${more} more`, 13)}</li>` : '';

  const textLines = shown.map((item) => `- ${[item.title, item.summary?.trim(), timeOf(item.heldAt)].filter(Boolean).join(' · ')}`);
  if (more > 0) textLines.push(`- and ${more} more`);

  return {
    subject: `Overnight updates: ${count}`,
    html: renderEmailDocument({
      eyebrow: 'Morning digest',
      title: `Overnight updates (${items.length})`,
      bodyHtml:
        emailParagraph('Hi,') +
        emailParagraph(escapeHtml(intro)) +
        `<ul style="margin:0 0 8px;padding-left:18px;font-size:14px;line-height:20px;">${rows}${moreLine}</ul>` +
        emailParagraph(emailLink(home, 'Open VCFO Suite', { bold: true })),
      footerNote,
    }),
    text: ['Hi,', intro, textLines.join('\n'), `Open VCFO Suite: ${home}`].join('\n\n'),
  };
}
