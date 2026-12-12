/**
 * FIRM OS AGENTS (Plan A, Dec 2026). VCFO Suite does not build its own portal agents. It calls the
 * agents that already run in SBC Firm OS: Claude Managed Agents on the firm's enterprise Claude
 * console, which drive the live browser on SBC's AWS through their own connectors. VCFO Suite only
 * starts a session, hands the agent the client's data, shows the live browser, stops for a person at
 * every login, captcha, OTP, Aadhaar, DSC or EVC, payment and submit, and saves the result.
 *
 * This file reads the settings. Pure: no SDK, no db, so the tests and the status route import it.
 *
 *   CLAUDE_AGENTS_API_KEY              the console API key (local dev). On AWS set instead
 *   CLAUDE_AGENTS_API_KEY_SECRET_ID    the Secrets Manager secret that holds it.
 *   CLAUDE_AGENTS_BASE_URL             optional: the firm's API gateway, when the key must go through it.
 *   CLAUDE_AGENTS_ENVIRONMENT_ID       optional: the console environment; empty means the first one listed.
 *   CLAUDE_AGENTS_VAULT_IDS            optional: comma list of credential vaults; empty means every active one (up to 10).
 *   CLAUDE_AGENTS_WORKSPACE_ID         optional: sent as the anthropic-workspace-id header.
 *   CLAUDE_AGENTS_AGENT_IDS            optional: "G01=agent_…,G02=agent_…"; empty means found by name.
 *   FIRM_LIVE_VIEW_URL                 optional: the https page that shows the AWS live browser.
 *   FIRM_AGENTS_OFF=1                  switches every Firm OS agent off in this app.
 */

export const FIRM_AGENT_CODES = ['G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07', 'G08', 'G09', 'G10', 'G11', 'G12', 'GST-00'] as const;
export type FirmAgentCode = (typeof FIRM_AGENT_CODES)[number];

/** What each GST lane agent does, in the words Firm OS uses (src/content/firm360/gstLane.ts there). */
export const FIRM_AGENT_LABEL: Record<FirmAgentCode, string> = {
  G01: 'GST registration and amendments',
  G02: 'GSTR-1 and IFF',
  G03: 'E-invoice and e-way bill',
  G04: 'ITC reconciliation',
  G05: 'GSTR-3B and payment',
  G06: 'RCM, ISD, TDS and TCS',
  G07: 'LUT and refunds',
  G08: 'GSTR-9 and 9C',
  G09: 'GST notices',
  G10: 'GST appeals',
  G11: 'GST calendar',
  G12: 'GST regulatory watch',
  'GST-00': 'GST lane agent',
};

type Env = Record<string, string | undefined>;

export interface FirmAgentConfig {
  /** True when an API key (or its secret id) is set and the agents are not switched off. */
  configured: boolean;
  off: boolean;
  keySource: 'secrets_manager' | 'env' | 'none';
  baseUrl: string | null;
  environmentId: string | null;
  vaultIds: string[];
  workspaceId: string | null;
  agentIds: Partial<Record<FirmAgentCode, string>>;
  liveViewUrl: string | null;
  /** The settings still to add, by env name, for the status card. */
  missing: string[];
}

const clean = (v: string | undefined): string | null => {
  const t = v?.trim();
  return t ? t : null;
};

const ID = /^[A-Za-z0-9_-]{1,128}$/;

/** "G01=agent_1, G02=agent_2" as a map. Unknown codes and odd ids are dropped. */
export function parseAgentIds(raw: string | undefined): Partial<Record<FirmAgentCode, string>> {
  const out: Partial<Record<FirmAgentCode, string>> = {};
  for (const part of (raw ?? '').split(',')) {
    const [code, id] = part.split('=').map((s) => s.trim());
    if (!code || !id || !ID.test(id)) continue;
    const upper = code.toUpperCase();
    if ((FIRM_AGENT_CODES as readonly string[]).includes(upper)) out[upper as FirmAgentCode] = id;
  }
  return out;
}

/** An https page only, so a typo cannot put another kind of address in the app's frame. */
export function safeLiveViewUrl(raw: string | undefined): string | null {
  const v = clean(raw);
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

export function readFirmAgentConfig(env: Env = process.env): FirmAgentConfig {
  const off = /^(1|true|yes|on)$/i.test(env.FIRM_AGENTS_OFF?.trim() ?? '');
  const keySource = clean(env.CLAUDE_AGENTS_API_KEY_SECRET_ID) ? 'secrets_manager' : clean(env.CLAUDE_AGENTS_API_KEY) ? 'env' : 'none';
  const missing: string[] = [];
  if (keySource === 'none') missing.push('CLAUDE_AGENTS_API_KEY');
  const liveViewUrl = safeLiveViewUrl(env.FIRM_LIVE_VIEW_URL);
  return {
    configured: keySource !== 'none' && !off,
    off,
    keySource,
    baseUrl: clean(env.CLAUDE_AGENTS_BASE_URL),
    environmentId: clean(env.CLAUDE_AGENTS_ENVIRONMENT_ID),
    vaultIds: (env.CLAUDE_AGENTS_VAULT_IDS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => ID.test(s))
      .slice(0, 10),
    workspaceId: clean(env.CLAUDE_AGENTS_WORKSPACE_ID),
    agentIds: parseAgentIds(env.CLAUDE_AGENTS_AGENT_IDS),
    liveViewUrl,
    missing,
  };
}

/** The note the Run on portal card shows when the agents cannot run. Null when they can. */
export function firmAgentBlockedNote(config: Pick<FirmAgentConfig, 'configured' | 'off'>): string | null {
  if (config.off) return 'Firm OS agents are switched off in this app.';
  if (!config.configured) return 'API key not set. Add CLAUDE_AGENTS_API_KEY to turn this on.';
  return null;
}

/* --------------------------------------------------------------------- which agent */

/** The subjects that have a Firm OS agent, and which one. Everything else has none yet. */
export const REGISTRATION_AGENT: Record<string, FirmAgentCode> = {
  'reg-4': 'G01',
  'reg-5': 'G07',
};

export const OBLIGATION_AGENT: Record<string, FirmAgentCode> = {
  'gst-gstr-1': 'G02',
  'gst-gstr-3b': 'G05',
  'gst-gstr-9': 'G08',
  'gst-gstr-9c': 'G08',
};

export type FirmAgentSubject =
  | { kind: 'registration'; stepId: string }
  | { kind: 'obligation'; obligationId: string; instanceId: string };

export function agentCodeFor(subject: FirmAgentSubject): FirmAgentCode | null {
  if (subject.kind === 'registration') return REGISTRATION_AGENT[subject.stepId] ?? null;
  return OBLIGATION_AGENT[subject.obligationId] ?? null;
}

/** One key per card: `registration:reg-4`, `obligation:<instance id>`. */
export function subjectKeyOf(subject: FirmAgentSubject): string {
  return subject.kind === 'registration' ? `registration:${subject.stepId}` : `obligation:${subject.instanceId}`;
}

/**
 * The agent code a console agent's name carries, the way Firm OS reads it
 * (`classifyClaudeAgent` in src/lib/contracts/claudeAgents.ts there): "SBC GST G01 …" is G01 and
 * "SBC GST Lane Agent" is GST-00.
 */
export function agentCodeFromName(name: string): FirmAgentCode | null {
  const g = /^SBC GST G(\d{2})\b/i.exec(name.trim());
  if (g) {
    const code = `G${g[1]}`;
    return (FIRM_AGENT_CODES as readonly string[]).includes(code) ? (code as FirmAgentCode) : null;
  }
  return /^SBC GST Lane Agent\b/i.test(name.trim()) ? 'GST-00' : null;
}
