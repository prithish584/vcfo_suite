import 'server-only';

import { z } from 'zod';
import type { AuthContext } from '@/auth/guards';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { resolveEngagementRecipients, type EngagementParty, type EngagementRecipients } from '@/db/repositories/engagement-recipients';
import type { ChangesetRecipient } from '@/lib/ask/changeset/types';
import { emailParagraph, emailSignature, escapeHtml, renderEmailDocument } from '@/lib/email/email-layout';
import { formatReplyTo, sendEmail } from '@/lib/email/send-email';
import { CLIENT_MESSAGES_OFF } from '@/lib/notify/outbound-gate';
import { queueWhatsAppSends } from '@/lib/notify/send-whatsapp';
import { firstNameOf } from '@/lib/notify/templates';
import { whatsappConsentOf } from '@/lib/reminders/reminder-rules';
import { clientMessagesCheck, jsonTarget, loadEngagement, oneRow, recheckOf, STAFF_ROLES, unavailable } from '../shared';
import { defineAction, type ActionContext, type ActionRecheck } from '../types';

/**
 * EMAIL.SEND and WHATSAPP.SEND (docs/specs/ask-general/SPEC.md, Changes 6; loop item 3.5).
 *
 * Both are T3: the agent only drafts a card that names every recipient exactly, and nothing leaves
 * until the person accepts it. The sends are the app's own: `sendEmail` (the system of record) and
 * `queueWhatsAppSends` (the background nudge on an approved Meta template; WhatsApp has no free
 * text). Recipients may only be people on the project (its clients, leads, managers and firm
 * admins) or the sender, so a planted instruction cannot mail someone outside it. When an email
 * also asks for a WhatsApp nudge, the email goes first and a WhatsApp failure never undoes it or
 * turns the result into an error (CLAUDE.md golden rule 6).
 */

const emailList = z.array(z.string().trim().toLowerCase().email()).max(10);

export const emailInput = z.object({
  engagementId: z.string().min(1),
  to: emailList.min(1),
  cc: emailList.optional(),
  subject: z.string().trim().min(2).max(200),
  /** Also send the project's opted-in clients a WhatsApp nudge (the reminder template, with the subject). */
  whatsappNudge: z.boolean().optional(),
  /** The email body, plain text; blank lines start new paragraphs. */
  value: z.string().trim().min(2).max(8000),
});
export type EmailInput = z.infer<typeof emailInput>;

export const whatsappInput = z.object({
  engagementId: z.string().min(1),
  /** What the client is reminded about: the template's item title (one short line, no identity numbers). */
  value: z.string().trim().min(2).max(120),
});
export type WhatsappInput = z.infer<typeof whatsappInput>;

type Party = EngagementParty & { role: string };

/** Everyone on the project who may receive a message from chat, once per address. */
function projectParties(found: EngagementRecipients): Party[] {
  const all: Party[] = [
    ...found.clients.map((p) => ({ ...p, role: 'client' })),
    ...found.leads.map((p) => ({ ...p, role: 'lead' })),
    ...found.managers.map((p) => ({ ...p, role: 'manager' })),
    ...found.admins.map((p) => ({ ...p, role: 'admin' })),
  ];
  const seen = new Set<string>();
  return all.filter((p) => {
    const key = p.email?.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type EmailChecked = ActionRecheck & { recipients: ChangesetRecipient[]; company: string; dbId: string | null };

async function checkEmail(actx: ActionContext, input: EmailInput): Promise<EmailChecked> {
  const none = { recipients: [], company: 'the client', dbId: null };
  const loaded = await loadEngagement(actx.auth, input.engagementId);
  if (!loaded) return { ...unavailable(), ...none };
  const found = await resolveEngagementRecipients(loaded.row.id);
  if (!found) return { ...unavailable(), ...none };
  const parties = projectParties(found);
  const self = actx.auth.email?.trim().toLowerCase();
  const byEmail = new Map(parties.map((p) => [p.email.trim().toLowerCase(), p]));
  const named = (email: string, kind: 'to' | 'cc'): ChangesetRecipient => {
    const p = byEmail.get(email);
    return { name: p?.name || (email === self ? (actx.auth.name ?? email) : email), email, role: kind === 'cc' ? `cc${p ? ` · ${p.role}` : ''}` : (p?.role ?? (email === self ? 'you' : 'unknown')) };
  };
  const addresses = [...input.to, ...(input.cc ?? [])];
  const strangers = addresses.filter((e) => !byEmail.has(e) && e !== self);
  const recipients = [...input.to.map((e) => named(e, 'to')), ...(input.cc ?? []).map((e) => named(e, 'cc'))];
  const preview = input.value.length > 160 ? `${input.value.slice(0, 157)}…` : input.value;
  const gate = await clientMessagesCheck('email', input.to, { cc: input.cc, purpose: 'ask.email.send' });
  return {
    ...recheckOf(
      [
        { rule: 'scope', ok: true },
        strangers.length
          ? { rule: 'recipients', ok: false, message: `${strangers.join(', ')} ${strangers.length === 1 ? 'is' : 'are'} not on this project. Chat may only email the project's clients, leads, managers and admins, or you.` }
          : { rule: 'recipients', ok: true },
        gate,
      ],
      { oldValue: '', value: input.value, displayOld: '', displayNew: `“${input.subject}” · ${preview}${input.whatsappNudge ? ' · with a WhatsApp nudge' : ''}` },
    ),
    recipients,
    company: loaded.companyName,
    dbId: loaded.row.id,
  };
}

/** Clients who agreed to WhatsApp and can be reached on it. */
function whatsappClients(found: EngagementRecipients): EngagementParty[] {
  return found.clients.filter((p) => whatsappConsentOf(p) === 'opted_in');
}

function whatsappSends(found: EngagementRecipients, company: string, item: string, now: Date) {
  const day = now.toISOString().slice(0, 10);
  const tag = [...item].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36);
  return whatsappClients(found).map((party) => ({
    engagementId: found.dbId,
    recipientProfileId: party.userId,
    event: 'client_reminder' as const,
    variables: { firstName: firstNameOf(party.name), companyName: company, stepTitle: item },
    // One nudge per person, item and day, even if a card is accepted twice.
    dedupeId: `ask-wa:${found.dbId}:${party.userId}:${day}:${tag}`,
  }));
}

function emailHtml(auth: AuthContext, subject: string, body: string): string {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((p) => emailParagraph(escapeHtml(p.trim()).replace(/\n/g, '<br>')))
    .join('');
  return renderEmailDocument({ title: subject, bodyHtml: paragraphs, signatureHtml: auth.email ? emailSignature(auth.name ?? auth.email, auth.email) : undefined });
}

export const sendEmailAction = defineAction({
  name: 'email.send',
  description:
    "Email people on one client's project (its clients, leads, managers or admins, by their email address) with a subject and a plain-text body you draft. The card shows every recipient; it is sent only when the person accepts. Set whatsappNudge to also send the project's opted-in clients a short WhatsApp reminder about the subject.",
  capability: 'Email a client or the project team (you see the draft and every recipient first)',
  input: emailInput,
  tier: 'T3',
  roles: STAFF_ROLES,
  async preview(actx, input) {
    const checked = await checkEmail(actx, input);
    const { recipients, company, dbId: _dbId, ...rest } = checked;
    return oneRow({
      title: `Email to ${company}`,
      tier: 'T3',
      engagementId: input.engagementId,
      action: 'email.send',
      target: jsonTarget({ engagementId: input.engagementId, to: input.to, cc: input.cc, subject: input.subject, whatsappNudge: input.whatsappNudge }),
      label: 'Email',
      checked: rest,
      recipients,
    });
  },
  async recheck(actx, input) {
    const { recipients: _r, company: _c, dbId: _d, ...rest } = await checkEmail(actx, input);
    return rest;
  },
  async execute(actx, input) {
    const checked = await checkEmail(actx, input);
    if (!checked.canApply || !checked.dbId) return { ok: false, error: checked.heldReason ?? 'This email cannot be sent.' };
    const sent = await sendEmail({
      to: input.to,
      ...(input.cc?.length ? { cc: input.cc } : {}),
      subject: input.subject,
      text: input.value,
      html: emailHtml(actx.auth, input.subject, input.value),
      ...(actx.auth.email ? { replyTo: formatReplyTo({ name: actx.auth.name, email: actx.auth.email }) } : {}),
      purpose: 'ask.email.send',
    });
    if (!sent.ok) {
      if (sent.error === CLIENT_MESSAGES_OFF) return { ok: false, error: 'Client messages are off, so nothing was sent to a client.' };
      return { ok: false, error: sent.skipped ? 'Email is not set up here, so nothing was sent.' : 'The email could not be sent.' };
    }
    await recordAuditEvent(actx.auth, {
      engagementId: checked.dbId,
      action: 'ask.email.sent',
      summary: `Emailed “${input.subject}” from Ask VCFO`,
      metadata: { via: 'ask', to: input.to, cc: input.cc ?? [], runId: actx.runId },
      result: 'ok',
    });

    // The email is sent and stays sent; the WhatsApp nudge is extra and can only add a note.
    let nudge = '';
    if (input.whatsappNudge) {
      try {
        const found = await resolveEngagementRecipients(checked.dbId);
        const sends = found ? whatsappSends(found, checked.company, input.subject, actx.now) : [];
        if (sends.length) await queueWhatsAppSends(sends);
        nudge = sends.length ? ` and queued a WhatsApp nudge to ${sends.length}` : '; no client has agreed to WhatsApp, so no nudge went';
      } catch (error) {
        console.warn('[ask-vcfo] WhatsApp nudge failed after the email was sent', error);
        nudge = '; the WhatsApp nudge could not be queued';
      }
    }
    return { ok: true, summary: `Sent “${input.subject}” to ${input.to.length + (input.cc?.length ?? 0)} ${input.to.length + (input.cc?.length ?? 0) === 1 ? 'person' : 'people'}${nudge}` };
  },
});

type WhatsappChecked = ActionRecheck & { recipients: ChangesetRecipient[]; company: string; found: EngagementRecipients | null };

async function checkWhatsapp(actx: ActionContext, input: WhatsappInput): Promise<WhatsappChecked> {
  const loaded = await loadEngagement(actx.auth, input.engagementId);
  const found = loaded ? await resolveEngagementRecipients(loaded.row.id) : null;
  if (!loaded || !found) return { ...unavailable(), recipients: [], company: 'the client', found: null };
  const reachable = whatsappClients(found);
  const recipients = reachable.map((p) => ({ name: p.name || p.email, email: p.email, role: 'client · WhatsApp' }));
  const gate = await clientMessagesCheck('whatsapp', reachable.map((p) => p.phoneE164 ?? '').filter(Boolean), { purpose: 'notify.client_reminder' });
  return {
    ...recheckOf(
      [
        { rule: 'scope', ok: true },
        reachable.length ? { rule: 'recipients', ok: true } : { rule: 'recipients', ok: false, message: 'No client on this project has agreed to WhatsApp messages.' },
        gate,
      ],
      { oldValue: '', value: input.value, displayOld: '', displayNew: `WhatsApp reminder: ${loaded.companyName} · ${input.value}` },
    ),
    recipients,
    company: loaded.companyName,
    found,
  };
}

export const sendWhatsappAction = defineAction({
  name: 'whatsapp.send',
  description:
    "Send the project's clients who agreed to WhatsApp a short reminder on the approved reminder template: \"<company>: a reminder about <item>\". value is the item, one short line (no identity numbers). Free text is not possible on WhatsApp. The card names every recipient; it goes only when the person accepts.",
  capability: 'Send a client a WhatsApp reminder (you see who gets it first)',
  input: whatsappInput,
  tier: 'T3',
  roles: STAFF_ROLES,
  async preview(actx, input) {
    const { recipients, company, found: _f, ...rest } = await checkWhatsapp(actx, input);
    return oneRow({
      title: `WhatsApp to ${company}`,
      tier: 'T3',
      engagementId: input.engagementId,
      action: 'whatsapp.send',
      target: jsonTarget({ engagementId: input.engagementId }),
      label: 'WhatsApp reminder',
      checked: rest,
      recipients,
    });
  },
  async recheck(actx, input) {
    const { recipients: _r, company: _c, found: _f, ...rest } = await checkWhatsapp(actx, input);
    return rest;
  },
  async execute(actx, input) {
    const checked = await checkWhatsapp(actx, input);
    if (!checked.canApply || !checked.found) return { ok: false, error: checked.heldReason ?? 'This message cannot be sent.' };
    const sends = whatsappSends(checked.found, checked.company, input.value, actx.now);
    try {
      await queueWhatsAppSends(sends);
    } catch (error) {
      console.warn('[ask-vcfo] WhatsApp queue failed', error);
      return { ok: false, error: 'The WhatsApp message could not be queued.' };
    }
    await recordAuditEvent(actx.auth, {
      engagementId: checked.found.dbId,
      action: 'ask.whatsapp.queued',
      summary: `Queued a WhatsApp reminder from Ask VCFO: ${input.value}`,
      metadata: { via: 'ask', recipients: sends.map((s) => s.recipientProfileId), runId: actx.runId },
      result: 'ok',
    });
    return { ok: true, summary: `Queued the WhatsApp reminder to ${sends.length} ${sends.length === 1 ? 'client' : 'clients'}` };
  },
});
