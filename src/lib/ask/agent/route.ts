import type { RouterIntent } from '@/lib/ask/paths';

/**
 * Which chat messages go to the agent loop once ASK_AGENT_LOOP_ENABLED is on. Everything else keeps
 * the cheap paths. Two kinds go:
 *
 *   1. do_work that the action picker and the data router both left unsettled (the pipeline asks
 *      this only after both returned nothing);
 *   2. an open question in several steps: a data question ("project_status", "ops_query") whose
 *      wording asks for a chain of look-ups, a comparison or a plan, not one list.
 *
 * Pure and code only, so the choice costs no model call.
 */

const MULTI_STEP: readonly RegExp[] = [
  /\band then\b/i,
  /\bafter that\b/i,
  /\bfor (?:each|every)\b/i,
  /\bcompare\b/i,
  /\bstep by step\b/i,
  /\bwork out\b/i,
  /\bwhat should i do\b/i,
  /\bplan (?:for|my|the)\b/i,
  /\bcheck .+ and (?:tell|list|show|remind|draft|prepare)\b/i,
];

const OPEN_INTENTS: ReadonlySet<RouterIntent> = new Set(['project_status', 'ops_query']);

export function isOpenMultiStep(intent: RouterIntent, message: string): boolean {
  if (!OPEN_INTENTS.has(intent)) return false;
  const text = message.trim();
  if (text.length < 20) return false;
  return MULTI_STEP.some((pattern) => pattern.test(text));
}
