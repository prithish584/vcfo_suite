/**
 * AGENT KINDS — the avatar system for agents (owner, 12 Dec 2026: "take the avatar/mascot robot
 * idea and do something similar"; 13 Dec 2026: the TP Doc Gen AI family look in VCFO colours).
 * Every agent is the same metal mascot family (`components/agents/mascot/`); what tells agents
 * apart is its chassis (head shape and top), its accent colour and, for the registration agents,
 * a role badge with one glyph. The accent is never per lead, so the GST agent and the LUT agent
 * no longer share a colour just because they sit under the same lead.
 *
 * Pure and client-safe. The accents are the `agent-*` design tokens
 * (docs/design/design-tokens.json), so light and dark mode both hold contrast.
 */

import type { MascotChassis } from '@/lib/card-agents/mascot-chassis';

export type AgentKind =
  /** The onboarding family that Ask VCFO hands work through (VCFO plans the chain once). */
  | 'vcfo'
  | 'applicability'
  | 'calendar'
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

export type AgentGlyph = 'scale' | 'calendar' | 'inbox' | 'pen' | 'bars' | 'percent' | 'umbrella' | 'factory' | 'briefcase' | 'awning' | 'globe' | 'doc' | 'grid';

export interface AgentKindLook {
  /** Short display name ("GST Agent"). */
  name: string;
  glyph: AgentGlyph;
  /** The design token that fills the badge (`oklch(var(--<token>))`). */
  token: string;
  /** The mascot head shape and top (`mascot-chassis.ts`). */
  chassis: MascotChassis;
}

export const AGENT_KINDS: Record<AgentKind, AgentKindLook> = {
  vcfo: { name: 'VCFO', glyph: 'grid', token: 'brand', chassis: 'host' },
  applicability: { name: 'Applicability Agent', glyph: 'scale', token: 'agent-coral', chassis: 'dish' },
  calendar: { name: 'Calendar Agent', glyph: 'calendar', token: 'agent-amber', chassis: 'binder' },
  intake: { name: 'Intake Agent', glyph: 'inbox', token: 'agent-blue', chassis: 'hopper' },
  drafter: { name: 'Drafter Agent', glyph: 'pen', token: 'agent-violet', chassis: 'page' },
  reporter: { name: 'Reporter Agent', glyph: 'bars', token: 'agent-teal', chassis: 'flag' },
  gst: { name: 'GST Agent', glyph: 'percent', token: 'agent-green', chassis: 'dish' },
  'pf-esi': { name: 'PF & ESI Agent', glyph: 'umbrella', token: 'agent-indigo', chassis: 'binder' },
  msme: { name: 'MSME Agent', glyph: 'factory', token: 'agent-amber', chassis: 'hopper' },
  pt: { name: 'PT Agent', glyph: 'briefcase', token: 'agent-coral', chassis: 'page' },
  shops: { name: 'Shops Agent', glyph: 'awning', token: 'agent-pink', chassis: 'flag' },
  lut: { name: 'LUT Agent', glyph: 'globe', token: 'agent-cyan', chassis: 'dish' },
  registration: { name: 'Registration Agent', glyph: 'doc', token: 'upcoming', chassis: 'binder' },
  agents: { name: 'Agents', glyph: 'grid', token: 'brand', chassis: 'host' },
};

/**
 * The onboarding family (VCFO and its five specialists). They are told apart by chassis alone, so
 * their mascots carry no role badge; every other kind keeps its badge.
 */
export const AGENT_FAMILY: readonly AgentKind[] = ['vcfo', 'intake', 'applicability', 'calendar', 'drafter', 'reporter'];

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

/** The kind of an agent by its task id, or null when it has no kind of its own (leads, filings). */
export function agentKindOf(taskId: string | null | undefined): AgentKind | null {
  if (!taskId) return null;
  return KIND_BY_TASK[taskId] ?? null;
}

/** The Ask VCFO agent's task id (`card-agents/overview.ts`), drawn as the VCFO host mascot. */
const ASK_VCFO_TASK_ID = 'ask-vcfo';

/** The mascot kind of an agent: its own kind, VCFO for Ask VCFO, or null for a plain character. */
export function mascotKindOf(taskId: string | null | undefined): AgentKind | null {
  if (taskId === ASK_VCFO_TASK_ID) return 'vcfo';
  return agentKindOf(taskId);
}

/** Avatar states: idle, working (the visor bars climb), needs review (amber mark), error (red mark). */
export type AgentBotState = 'idle' | 'working' | 'review' | 'error';
