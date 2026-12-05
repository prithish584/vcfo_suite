import { agentPlanSchema } from '@/data/ask/schema';
import type { LlmTool } from '@/lib/ask/provider';
import type { AgentPlan } from './types';

/**
 * The `show_plan` tool (ask-general SPEC, Changes 4). The model calls it after reading and before
 * the first change, with a goal line and numbered steps tagged read or write. The loop handles it
 * itself, as it handles the closing answer:
 *
 *   - a plan with only read steps is shown and runs at once (nothing changes, so nothing waits);
 *   - a plan with a write step stops the run with the `plan` outcome, the run waits at
 *     `waiting_approval`, and the person presses Run, Edit or Cancel on the plan card.
 *
 * This file is pure, so the loop and the tests can import it without the server.
 */

export const SHOW_PLAN_TOOL = 'show_plan';

export const showPlanDefinition: LlmTool = {
  name: SHOW_PLAN_TOOL,
  description:
    'Show the person your plan before you change anything: a one-line goal and the numbered steps, each tagged read (looks something up) or write (prepares a change on a card). A plan with a write step waits for the person to press Run; a plan with only read steps runs at once. Call it once, after reading and before the first do_* tool.',
  input_schema: {
    type: 'object',
    properties: {
      goal: { type: 'string', description: 'What the plan achieves, in one line.' },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'The step in a few words, naming the client when there is one.' },
            kind: { type: 'string', enum: ['read', 'write'] },
          },
          required: ['text', 'kind'],
        },
      },
    },
    required: ['goal', 'steps'],
  },
};

/** The plan the model sent, checked; null when it is malformed. */
export function parsePlan(raw: unknown): AgentPlan | null {
  const parsed = agentPlanSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export const planHasWrites = (plan: AgentPlan): boolean => plan.steps.some((s) => s.kind === 'write');

/** What the loop tells the model after a read-only plan, which runs at once. */
export const PLAN_AUTO_RUN = 'The plan has no changes, so it runs now. Carry it out step by step.';

/** What the loop tells the model after a fill plan, which runs without a Run press. */
export const PLAN_FILL_RUN = 'A fill needs no Run press, so the plan runs now. Carry it out step by step; the fill still comes to the person as a card.';

/**
 * A plan whose writes are all fills, or a request that is a fill: the person already asked for the
 * fill, and the fill card itself is where they look and press Fill now, so the plan does not wait.
 */
export function planIsFill(plan: AgentPlan, request: string, isFillRequest: (text: string) => boolean): boolean {
  const writes = plan.steps.filter((s) => s.kind === 'write');
  if (writes.length === 0) return false;
  return isFillRequest(request) || writes.every((s) => /\b(fill|filling|filled)\b/i.test(s.text));
}

/** What the model is told when the person pressed Run. */
export const PLAN_APPROVED = 'The person pressed Run on the plan. Carry it out now, step by step; every change still goes on a card.';

/** What the model is told when the person edited the plan before pressing Run. */
export function planEdited(plan: AgentPlan): string {
  const steps = plan.steps.map((s, i) => `${i + 1}. ${s.text} (${s.kind})`).join('\n');
  return `The person edited the plan and pressed Run. Carry out this plan instead, step by step; every change still goes on a card.\nGoal: ${plan.goal}\n${steps}`;
}

/** The result other tool calls of the plan's turn get while the plan waits. */
export const PLAN_WAITING = 'Not run: the plan waits for the person. Call this again after they press Run.';
