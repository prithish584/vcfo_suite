/**
 * FIRM OS LINK (Dec 2026). SBC Firm OS reads VCFO Suite through one Model Context Protocol endpoint,
 * `/api/mcp`, so its Jarvis desk can answer questions about any client's registrations, compliances,
 * filings, tasks and requests. Firm OS already has the client side: its "vCFO Suite" connector, set
 * with VCFO_MCP_URL and VCFO_MCP_TOKEN there. Notes: `docs/context/notes/firm-os-link.md`.
 *
 * This file reads the settings. Pure: no db, no SDK, so the tests and the route import it.
 *
 *   FIRM_OS_MCP_TOKEN                the shared key, at least 32 characters (local dev). On AWS set
 *   FIRM_OS_MCP_TOKEN_SECRET_ID      instead the Secrets Manager secret that holds it.
 *   FIRM_OS_MCP_SERVICE_EMAIL        optional: the VCFO Suite login the link acts as when Firm OS does
 *                                    not name the person asking. Without it, such a call is refused.
 *   FIRM_OS_MCP_WRITES=cards         optional: Firm OS may prepare approval cards. Off by default.
 *   FIRM_OS_MCP_OFF=1                switches the link off.
 */

type Env = Record<string, string | undefined>;

export const MIN_TOKEN_LENGTH = 32;
/** How long a card prepared from Firm OS stays open in the Approvals inbox. */
export const CARD_HOURS = 72;

export interface FirmOsLinkConfig {
  off: boolean;
  /** Where the key comes from, from env var presence only. */
  keySource: 'secrets_manager' | 'env' | 'none';
  /** The login used when Firm OS names no person; null when unset or not an email. */
  serviceEmail: string | null;
  /** True when Firm OS may prepare approval cards (never direct writes). */
  writes: boolean;
  /** True when the link can answer: a key is set and it is not switched off. */
  ready: boolean;
  /** The settings still to add, by env name. */
  missing: string[];
}

const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;

/** A plain email address in lower case, or null. */
export function cleanEmail(raw: string | null | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  return v && v.length <= 254 && EMAIL.test(v) ? v : null;
}

export function readFirmOsLinkConfig(env: Env = process.env): FirmOsLinkConfig {
  const off = ['1', 'true', 'yes', 'on'].includes((env.FIRM_OS_MCP_OFF ?? '').trim().toLowerCase());
  const keySource = env.FIRM_OS_MCP_TOKEN_SECRET_ID?.trim() ? 'secrets_manager' : env.FIRM_OS_MCP_TOKEN?.trim() ? 'env' : 'none';
  const serviceEmail = cleanEmail(env.FIRM_OS_MCP_SERVICE_EMAIL);
  const writes = (env.FIRM_OS_MCP_WRITES ?? '').trim().toLowerCase() === 'cards';
  const missing = keySource === 'none' ? ['FIRM_OS_MCP_TOKEN'] : [];
  return { off, keySource, serviceEmail, writes, ready: !off && keySource !== 'none', missing };
}
