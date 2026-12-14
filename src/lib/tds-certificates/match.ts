/**
 * TDS certificate sharing (owner, 14 Dec 2026): which certificate goes to whom. Pure, so the
 * board, the Send all list and the tests share one rule.
 *
 * A certificate is matched to a recipient ONLY by the PAN in its file name, the way TRACES names
 * the files it gives out (`ABCDE1234F_Q2_2026-27.pdf`). A file with no PAN, with two different
 * PANs, with a PAN that has no saved recipient, or whose recipient has no valid email is held, with
 * the reason, and never sent. Nothing is guessed from a name.
 */

/** The obligations whose certificates this feature shares: Form 16 (salary) and Form 16A (other payments). */
export const TDS_CERTIFICATE_OBLIGATIONS: readonly string[] = ['it-form-16', 'it-tds-cert-16a'];

export function isTdsCertificateObligation(obligationId: string | null | undefined): boolean {
  return Boolean(obligationId && TDS_CERTIFICATE_OBLIGATIONS.includes(obligationId));
}

/** The form a certificate of this obligation is, for the email's words. */
export function certificateFormName(obligationId: string): string {
  return obligationId === 'it-form-16' ? 'Form 16' : 'Form 16A';
}

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
/** A PAN inside a file name: not touching another letter or digit on either side. */
const PAN_IN_TEXT = /(?<![A-Z0-9])([A-Z]{5}[0-9]{4}[A-Z])(?![A-Z0-9])/g;
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export function normalizePan(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim().toUpperCase();
  return PAN.test(v) ? v : null;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim().toLowerCase();
  return v.length <= 200 && EMAIL.test(v) ? v : null;
}

/** Every different PAN in a file name, in the order they appear. */
export function pansInFileName(fileName: string): string[] {
  const base = fileName.replace(/\.[A-Za-z0-9]{1,5}$/, '').toUpperCase();
  const found: string[] = [];
  for (const m of base.matchAll(PAN_IN_TEXT)) if (!found.includes(m[1]!)) found.push(m[1]!);
  return found;
}

export interface MatchRecipient {
  id: string;
  pan: string;
  name: string;
  email: string;
  autoShare: boolean;
}

/** Why a certificate is held. */
export type HoldReason = 'no_pan' | 'several_pans' | 'no_recipient' | 'bad_email';

export const HOLD_COPY: Record<HoldReason, string> = {
  no_pan: 'No PAN in the file name. Rename the file so it holds the PAN, such as ABCDE1234F_Q2.pdf.',
  several_pans: 'The file name holds more than one PAN, so it is not clear who it is for.',
  no_recipient: 'No saved recipient has this PAN. Add the recipient with their email.',
  bad_email: 'The saved recipient has no valid email.',
};

export type CertificateMatch =
  | { status: 'matched'; pan: string; recipient: MatchRecipient }
  | { status: 'held'; pan: string | null; reason: HoldReason };

export function matchCertificate(fileName: string, recipients: readonly MatchRecipient[]): CertificateMatch {
  const pans = pansInFileName(fileName);
  if (pans.length === 0) return { status: 'held', pan: null, reason: 'no_pan' };
  if (pans.length > 1) return { status: 'held', pan: null, reason: 'several_pans' };
  const pan = pans[0]!;
  const recipient = recipients.find((r) => r.pan === pan);
  if (!recipient) return { status: 'held', pan, reason: 'no_recipient' };
  if (!normalizeEmail(recipient.email)) return { status: 'held', pan, reason: 'bad_email' };
  return { status: 'matched', pan, recipient };
}

/** Escapes text for the email's HTML. */
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The email that carries one certificate. Plain words; the certificate is the attachment. */
export function certificateEmail(input: {
  formName: string;
  recipientName: string;
  companyName: string;
  periodLabel: string | null;
  senderName: string;
}): { subject: string; html: string; text: string } {
  const period = input.periodLabel?.trim() ? ` for ${input.periodLabel.trim()}` : '';
  const subject = `${input.formName}${period} from ${input.companyName}`;
  const lines = [
    `Dear ${input.recipientName},`,
    `Please find attached your TDS certificate (${input.formName})${period}, issued by ${input.companyName}.`,
    'Please keep it for your records. If any detail on it is not right, reply to this email.',
    `Regards,\n${input.senderName}`,
  ];
  const text = lines.join('\n\n');
  const html = lines.map((l) => `<p>${esc(l).replace(/\n/g, '<br>')}</p>`).join('');
  return { subject, html, text };
}

/** Plain words for a failed send's reason code. */
export const SEND_ERROR_COPY: Record<string, string> = {
  outlook_not_connected: 'The approver has not connected Outlook in Settings > Connections.',
  outlook_reconnect: 'The approver needs to reconnect Outlook in Settings > Connections.',
  client_messages_off: 'Client emails are switched off for the app, so it was not sent.',
  file_missing: 'The certificate file could not be read from storage.',
  file_too_large: 'The certificate is larger than 3 MB, which Outlook does not take as an attachment here.',
  send_failed: 'Outlook did not accept the email. Try again.',
};

/** The largest certificate that goes as an attachment in one Graph sendMail request. */
export const MAX_CERTIFICATE_BYTES = 3 * 1024 * 1024;
