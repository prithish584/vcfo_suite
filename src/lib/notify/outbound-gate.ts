import 'server-only';

/**
 * Client messages gate (owner, 9 Dec 2026). While `CLIENT_MESSAGES` is not `on`, no email or
 * WhatsApp message may reach a client. A message still goes when every `to` recipient is firm
 * staff (an address at a firm domain, or an active staff profile's email or phone), or when its
 * purpose is exempt (receivables, invoices and MIS by default).
 *
 * The client features stay built. For testing, onboarded projects use firm addresses as their
 * client contacts (for example `name+webpt@sbcllp.in`), so the firm sees what clients would get.
 *
 * Every transport calls `gateOutbound` before it sends: SES and Resend (`send-email.ts`), Outlook
 * through Graph (`outlook/oauth.ts`), and WhatsApp through EUM, DoubleTick and the sign-in code
 * sender. The gate fails closed: an unset switch, or staff contacts that cannot be read, block
 * every address that is not at a firm domain.
 */

export type OutboundChannel = 'email' | 'whatsapp';

/** The skip reason every transport records for a blocked message. */
export const CLIENT_MESSAGES_OFF = 'client_messages_off';

export type OutboundInput = {
  channel: OutboundChannel;
  to: string[];
  cc?: string[];
  bcc?: string[];
  /** The caller's tag, such as `receivables.summary`. An exempt prefix lets the message through. */
  purpose?: string | null;
};

export type OutboundDecision = {
  /** False when any `to` recipient is blocked: the message is not sent at all. */
  send: boolean;
  to: string[];
  /** Cc and bcc with the blocked addresses removed. */
  cc: string[];
  bcc: string[];
  blocked: string[];
  reason: typeof CLIENT_MESSAGES_OFF | null;
};

export type StaffContacts = { emails: ReadonlySet<string>; phones: ReadonlySet<string> };

type Env = Record<string, string | undefined>;

const DEFAULT_FIRM_DOMAINS = ['sbcllp.in'];
const DEFAULT_EXEMPT_PURPOSES = ['receivables', 'invoices', 'mis'];
/**
 * Purposes that pass whatever `OUTBOUND_EXEMPT_PURPOSES` says. `demo_request` covers the two
 * Book a demo emails (17 Dec 2026): the firm notice goes to the firm's own `DEMO_REQUEST_TO`
 * list, and the confirmation answers the person who just filled in the public form. Neither
 * reaches a client of the firm.
 */
const ALWAYS_EXEMPT_PURPOSES = ['demo_request'];

/** True only when `CLIENT_MESSAGES=on`. Unset or anything else means off. */
export function clientMessagesOn(env: Env = process.env): boolean {
  return (env.CLIENT_MESSAGES ?? '').trim().toLowerCase() === 'on';
}

function listEnv(raw: string | undefined, fallback: string[]): string[] {
  if (raw === undefined) return fallback;
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Email domains whose addresses always pass (`FIRM_EMAIL_DOMAINS`, default `sbcllp.in`). */
export function firmEmailDomains(env: Env = process.env): string[] {
  return listEnv(env.FIRM_EMAIL_DOMAINS, DEFAULT_FIRM_DOMAINS).map((d) => d.replace(/^@/, ''));
}

/** Purpose prefixes that pass (`OUTBOUND_EXEMPT_PURPOSES`, default receivables, invoices and mis). */
export function exemptPurposes(env: Env = process.env): string[] {
  return listEnv(env.OUTBOUND_EXEMPT_PURPOSES, DEFAULT_EXEMPT_PURPOSES);
}

/** `receivables` exempts `receivables`, `receivables.summary` and `receivables:ping`. */
export function purposeIsExempt(purpose: string | null | undefined, env: Env = process.env): boolean {
  const p = purpose?.trim().toLowerCase();
  if (!p) return false;
  return [...ALWAYS_EXEMPT_PURPOSES, ...exemptPurposes(env)].some((e) => p === e || p.startsWith(`${e}.`) || p.startsWith(`${e}:`) || p.startsWith(`${e}_`));
}

/** The bare, lower-case address from `Name <a@b>` or `a@b`. */
export function bareEmail(addr: string): string {
  const m = addr.match(/<([^>]+)>/);
  return (m?.[1] ?? addr).trim().toLowerCase();
}

/** Digits only, so `+91 98765 43210` and `919876543210` compare equal. */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

function allowed(channel: OutboundChannel, addr: string, contacts: StaffContacts, domains: string[]): boolean {
  if (channel === 'whatsapp') {
    const d = phoneDigits(addr);
    return d.length > 0 && contacts.phones.has(d);
  }
  const email = bareEmail(addr);
  const at = email.lastIndexOf('@');
  if (at < 1) return false;
  const domain = email.slice(at + 1);
  if (domains.some((d) => domain === d || domain.endsWith(`.${d}`))) return true;
  return contacts.emails.has(email);
}

const clean = (list: string[] | undefined) => (list ?? []).map((a) => a.trim()).filter(Boolean);

/** The pure decision, for tests and for callers that already hold the staff contacts. */
export function decideOutbound(input: OutboundInput, contacts: StaffContacts, env: Env = process.env): OutboundDecision {
  const to = clean(input.to);
  const cc = clean(input.cc);
  const bcc = clean(input.bcc);
  if (clientMessagesOn(env) || purposeIsExempt(input.purpose, env)) {
    return { send: true, to, cc, bcc, blocked: [], reason: null };
  }
  const domains = firmEmailDomains(env);
  const ok = (a: string) => allowed(input.channel, a, contacts, domains);
  const blockedTo = to.filter((a) => !ok(a));
  const keptCc = cc.filter(ok);
  const keptBcc = bcc.filter(ok);
  const blocked = [...blockedTo, ...cc.filter((a) => !ok(a)), ...bcc.filter((a) => !ok(a))];
  if (blockedTo.length > 0) {
    return { send: false, to, cc: keptCc, bcc: keptBcc, blocked, reason: CLIENT_MESSAGES_OFF };
  }
  return { send: to.length > 0, to, cc: keptCc, bcc: keptBcc, blocked, reason: blocked.length ? CLIENT_MESSAGES_OFF : null };
}

/* ---- staff contacts, cached for a minute ---------------------------------------------------- */

const CACHE_MS = 60_000;
let cache: { at: number; contacts: StaffContacts } | null = null;
const EMPTY: StaffContacts = { emails: new Set(), phones: new Set() };

async function staffContacts(): Promise<StaffContacts> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.contacts;
  try {
    const { systemStaffContactSet } = await import('@/db/repositories/profiles');
    const raw = await systemStaffContactSet();
    const contacts: StaffContacts = {
      emails: new Set(raw.emails.map(bareEmail)),
      phones: new Set(raw.phones.map(phoneDigits).filter(Boolean)),
    };
    cache = { at: Date.now(), contacts };
    return contacts;
  } catch (err) {
    // Fail closed: only firm domains pass while staff contacts cannot be read.
    console.warn('[outbound-gate] staff contacts unavailable', err instanceof Error ? err.message : err);
    return EMPTY;
  }
}

/** For tests: forget the cached staff contacts. */
export function resetOutboundGateCache(): void {
  cache = null;
}

/**
 * Decides whether a message may go, and to whom. Skips the staff lookup when the switch is on or
 * the purpose is exempt. Logs every blocked address count (never the addresses themselves).
 */
export async function gateOutbound(input: OutboundInput): Promise<OutboundDecision> {
  const fast = clientMessagesOn() || purposeIsExempt(input.purpose);
  const decision = decideOutbound(input, fast ? EMPTY : await staffContacts());
  if (decision.blocked.length > 0) {
    console.log(`[outbound-gate] ${decision.send ? 'removed' : 'blocked'} ${decision.blocked.length} client recipient(s)`, {
      channel: input.channel,
      purpose: input.purpose ?? null,
    });
  }
  return decision;
}

/** Thrown by transports that report failure by throwing (Outlook through Graph). */
export class OutboundBlockedError extends Error {
  readonly code = CLIENT_MESSAGES_OFF;
  constructor() {
    super(CLIENT_MESSAGES_OFF);
    this.name = 'OutboundBlockedError';
  }
}
