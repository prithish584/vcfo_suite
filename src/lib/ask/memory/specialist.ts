import { agentNameOf, allSubAgents, findSubAgent } from '@/lib/assist-agents/catalog';

/**
 * Specialist playbooks (MEMORY-AND-AGENTS-PLAN Phase 4 item 5). Each task in the agent catalog
 * (`src/lib/assist-agents/catalog.ts`; the card agents are the same tasks) is a specialist, and its
 * playbook is the approved `ask_memories` rows whose `agent_id` is the task id. A playbook is text
 * for the model; it never grants a permission. Specialists never read each other's rows.
 *
 * Server code only: the catalog pulls in the portal packs, so a client component gets the names
 * from the Teach API instead of importing this file.
 */

export interface SpecialistOption {
  id: string;
  name: string;
}

/** True when the id is a task in the catalog. An unknown id is never stored or read. */
export function isSpecialistId(id: unknown): id is string {
  return typeof id === 'string' && Boolean(findSubAgent(id));
}

/** The robot's name on its card, for example "GSTR-3B Agent", or null for an unknown id. */
export function specialistName(id: string | null | undefined): string | null {
  const task = id ? findSubAgent(id) : undefined;
  return task ? agentNameOf(task) : null;
}

/** Every specialist, in catalog order, for the Teach page's agent filter. */
export function specialistOptions(): SpecialistOption[] {
  return allSubAgents().map((task) => ({ id: task.id, name: agentNameOf(task) }));
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The words that name a task: each part of its form ("MGT-7 / MGT-7A", "LUT (RFD-11)") and its robot's name without "Agent". */
function namesOf(task: ReturnType<typeof allSubAgents>[number]): string[] {
  const parts = task.form.split(/[()/]/).map((p) => p.trim());
  if (task.agentName) parts.push(task.agentName.replace(/\s+agent$/i, '').trim());
  // Short pieces ("16A") would match too much.
  return [...new Set(parts.filter((p) => p.length >= 3))];
}

const PATTERNS: Array<{ id: string; name: string; re: RegExp }> = allSubAgents().flatMap((task) =>
  namesOf(task).map((name) => ({ id: task.id, name: name.toLowerCase(), re: new RegExp(`(^|[^a-z0-9])${escape(name.toLowerCase())}($|[^a-z0-9+])`, 'i') })),
);

/**
 * The orchestrator's pick: the one specialist a request names by its form or its robot's name
 * ("prepare the GSTR-3B for Routeware" is the GSTR-3B Agent). Two or none named gives null, and the
 * run then reads no playbook. A name inside a longer name that also matched ("SPICe+" inside
 * "SPICe+ Part A") gives way to the longer one. Code decides this, so picking costs no model call.
 */
export function pickSpecialist(message: string): string | null {
  const hits = PATTERNS.filter((p) => p.re.test(message));
  const kept = hits.filter((hit) => !hits.some((other) => other.id !== hit.id && other.name.length > hit.name.length && other.name.includes(hit.name)));
  const ids = new Set(kept.map((hit) => hit.id));
  return ids.size === 1 ? [...ids][0]! : null;
}
