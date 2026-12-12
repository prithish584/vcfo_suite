/**
 * AGENT KINDS — the avatar system for agents (owner, 12 Dec 2026: "take the avatar/mascot robot
 * idea and do something similar"). Every agent draws the same calm robot head; what tells agents
 * apart is the role badge at its bottom-right: one glyph and one accent colour per agent kind.
 * The accent is never per lead, so the GST agent and the LUT agent no longer share a colour just
 * because they sit under the same lead.
 *
 * Pure and client-safe. The accents are the `agent-*` design tokens
 * (docs/design/design-tokens.json), so light and dark mode both hold contrast.
 */

export type AgentKind =
  | 'intake'
  | 'drafter'
  | 'reporter'
  | 'gst'
  | 'pf-esi'
  | 'msme'
  | 'pt'
  | 'shops'
  | 'lut'
  /** Any other registration agent: the neutral badge, until it gets a kind of its own. */
  | 'registration'
  /** The Agents group itself (sidebar and the Agents page head). */
  | 'agents';

export type AgentGlyph = 'inbox' | 'pen' | 'bars' | 'percent' | 'umbrella' | 'factory' | 'briefcase' | 'awning' | 'globe' | 'doc' | 'grid';

export interface AgentKindLook {
  /** Short display name ("GST Agent"). */
  name: string;
  glyph: AgentGlyph;
  /** The design token that fills the badge (`oklch(var(--<token>))`). */
  token: string;
}

export const AGENT_KINDS: Record<AgentKind, AgentKindLook> = {
  intake: { name: 'Intake Agent', glyph: 'inbox', token: 'agent-blue' },
  drafter: { name: 'Drafter Agent', glyph: 'pen', token: 'agent-violet' },
  reporter: { name: 'Reporter Agent', glyph: 'bars', token: 'agent-teal' },
  gst: { name: 'GST Agent', glyph: 'percent', token: 'agent-green' },
  'pf-esi': { name: 'PF & ESI Agent', glyph: 'umbrella', token: 'agent-indigo' },
  msme: { name: 'MSME Agent', glyph: 'factory', token: 'agent-amber' },
  pt: { name: 'PT Agent', glyph: 'briefcase', token: 'agent-coral' },
  shops: { name: 'Shops Agent', glyph: 'awning', token: 'agent-pink' },
  lut: { name: 'LUT Agent', glyph: 'globe', token: 'agent-cyan' },
  registration: { name: 'Registration Agent', glyph: 'doc', token: 'upcoming' },
  agents: { name: 'Agents', glyph: 'grid', token: 'brand' },
};

/** The CSS colour of a kind's accent. */
export function agentAccent(kind: AgentKind): string {
  return `oklch(var(--${AGENT_KINDS[kind].token}))`;
}

/**
 * The registration agents by catalog task id (`src/lib/assist-agents/catalog.ts`). PF and ESI
 * share a kind (both are payroll social security); every other `reg-*` task is the neutral
 * registration kind.
 */
const KIND_BY_TASK: Record<string, AgentKind> = {
  'gst-reg-01': 'gst',
  lut: 'lut',
  'pf-registration': 'pf-esi',
  'esi-registration': 'pf-esi',
  udyam: 'msme',
  pt: 'pt',
  'shops-establishment': 'shops',
  iec: 'registration',
  'pan-tan': 'registration',
  lei: 'registration',
  'trade-licence': 'registration',
  stpi: 'registration',
  trademark: 'registration',
  icegate: 'registration',
  'trademark-renewal': 'registration',
  clra: 'registration',
  'fc-gpr': 'registration',
  'fdi-reporting': 'registration',
  'odi-reporting': 'registration',
  'fla-return': 'registration',
  'fc-trs': 'registration',
  intake: 'intake',
  drafter: 'drafter',
  reporter: 'reporter',
};

/** The kind of an agent by its task id, or null when it keeps its older character face. */
export function agentKindOf(taskId: string | null | undefined): AgentKind | null {
  if (!taskId) return null;
  return KIND_BY_TASK[taskId] ?? null;
}

/** Avatar states: idle, working (the antenna dot pulses), needs review (amber ring), error (red ring). */
export type AgentBotState = 'idle' | 'working' | 'review' | 'error';
