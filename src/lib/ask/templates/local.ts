import type { AnswerEnvelope, AnswerLink, AskShell } from '@/data/ask/schema';
import type { AskLinkBase } from '@/lib/ask/resolve-href';
import { blocksFromToolResult } from './from-tools';

/**
 * List questions code answers alone. Each one names exactly one read tool with arguments the code
 * can derive, so the tool is called directly, a fixed sentence gives the count and a template
 * draws the rows: no model call. Only a short message that is the whole question matches; a longer
 * or a narrower one ("what is overdue for Acme") goes to the router as before.
 */

export interface LocalTemplateQuestion {
  key: string;
  tool: string;
  input: Record<string, unknown>;
  /** The sentence for a list with rows. */
  say(count: number, result: Record<string, unknown>): string;
  /** The sentence for an empty list. */
  none: string;
  link?: AnswerLink;
}

const many = (n: number, one: string, more: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : more}`;

const ASK = '(?:what(?: is| are|s)?|which|show(?: me)?|list|give me|tell me)';
const NOW = '(?: now| right now| today| currently)?';

const QUESTIONS: ReadonlyArray<LocalTemplateQuestion & { patterns: readonly RegExp[] }> = [
  {
    key: 'overdue',
    tool: 'listOverdueAndDueSoon',
    input: { days: 7 },
    patterns: [
      new RegExp(`^(?:${ASK} )?(?:is |are )?(?:all )?(?:the )?overdue(?: and due soon)?(?: filings?| compliances?| items?)?${NOW}$`),
      new RegExp(`^${ASK} (?:filings?|compliances?|items?) (?:is|are) overdue(?: or due soon)?${NOW}$`),
      new RegExp(`^(?:${ASK} )?(?:is |are )?due (?:soon|this week)$`),
    ],
    say: (n) => `${many(n, 'filing is', 'filings are')} overdue or due in the next 7 days.`,
    none: 'Nothing is overdue or due in the next 7 days.',
    link: { dest: { to: 'compliance', filter: 'overdue' }, label: 'Open Compliance', primary: true },
  },
  {
    key: 'waitingOnClient',
    tool: 'listWaitingOnClient',
    input: {},
    patterns: [
      new RegExp(`^(?:${ASK} |who is |who are )?(?:projects? )?(?:is |are )?(?:waiting|pending) (?:on|for|with) (?:the |a |our )?clients?${NOW}$`),
    ],
    say: (n) => `${many(n, 'project is', 'projects are')} waiting on the client.`,
    none: 'No projects are waiting on the client.',
    link: { dest: { to: 'list', list: 'projects', view: 'waiting' }, label: 'Open waiting projects', primary: true },
  },
  {
    key: 'approvals',
    // The one approval inbox (Phase 4): review cards, step approvals, OTP requests and certifier
    // checks, the same list as the control room's "Waiting for you".
    tool: 'listApprovalsInbox',
    input: {},
    patterns: [
      new RegExp(`^(?:${ASK} )?(?:needs|need|is waiting for|are waiting for|is pending|awaits) (?:my |an |our )?approvals?${NOW}$`),
      new RegExp(`^(?:${ASK} )?(?:my |the |all )?(?:pending approvals|approvals pending|approvals (?:are )?(?:pending|waiting))${NOW}$`),
    ],
    say: (n) => `${many(n, 'item is', 'items are')} waiting for your approval or your turn, yours first.`,
    none: 'Nothing is waiting for your approval.',
    link: { dest: { to: 'approvals' }, label: 'Open Approvals', primary: true },
  },
  {
    key: 'agentRuns',
    tool: 'listAgentRuns',
    input: {},
    patterns: [
      new RegExp(`^(?:${ASK} )?(?:the |my |all )?(?:agents? |agent runs? )?(?:is |are )?(?:still )?running${NOW}$`),
      new RegExp(`^(?:${ASK} )?(?:the |my |all )?(?:open |running )?agent runs?${NOW}$`),
    ],
    say: (n) => `${many(n, 'agent run is', 'agent runs are')} open, newest first. A person still logs in, types every OTP and presses Submit.`,
    none: 'No agent runs are open.',
  },
  {
    key: 'myDay',
    tool: 'getMyDay',
    input: {},
    patterns: [
      /^(?:plan |show (?:me )?|what is |whats )?my day(?: today)?$/,
      /^what should i do (?:first|today|now)$/,
      /^what(?: is|s) on my plate(?: today)?$/,
    ],
    say: (n) => `${many(n, 'item is', 'items are')} on your plate today, most urgent first.`,
    none: 'Nothing is on your plate today.',
  },
  {
    key: 'myTasks',
    tool: 'listTasks',
    input: { mine: true },
    patterns: [new RegExp(`^(?:${ASK} )?(?:is |are )?(?:all )?my (?:open )?tasks?${NOW}$`)],
    say: (n) => `You have ${many(n, 'open task', 'open tasks')}.`,
    none: 'You have no open tasks.',
  },
  {
    key: 'mySteps',
    tool: 'listMySteps',
    input: {},
    patterns: [new RegExp(`^(?:${ASK} )?(?:is |are )?(?:all )?my (?:open )?steps?${NOW}$`), /^what(?: is|s) on me$/],
    say: (n) => `${many(n, 'step is', 'steps are')} open on your side.`,
    none: 'No steps are open on your side.',
  },
  {
    key: 'stuck',
    tool: 'listStuck',
    input: {},
    patterns: [
      new RegExp(`^(?:${ASK} )?(?:projects? |clients? )?(?:is |are )?stuck${NOW}$`),
      new RegExp(`^(?:${ASK} )?(?:the |all )?stuck projects?${NOW}$`),
    ],
    say: (n) => `${many(n, 'project is', 'projects are')} not on track.`,
    none: 'No projects are stuck.',
  },
  {
    key: 'firmPulse',
    tool: 'getFirmPulse',
    input: {},
    patterns: [/^(?:show (?:me )?|what is |whats )?(?:the )?firm pulse$/, /^how is the firm doing(?: today)?$/],
    say: (_n, result) => `${many(Number(result.activeProjects) || 0, 'project is', 'projects are')} active. The counts that need attention are below.`,
    none: 'No projects are active.',
  },
];

/** A whole question is short; anything longer names a client, a period or a second subject. */
const MAX_WORDS = 9;

const plain = (text: string) => text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

/** The list question this message is, word for word, or null. */
export function matchLocalTemplate(message: string): LocalTemplateQuestion | null {
  const key = plain(message);
  if (!key || key.split(' ').length > MAX_WORDS) return null;
  return QUESTIONS.find((q) => q.patterns.some((pattern) => pattern.test(key))) ?? null;
}

/**
 * The answer for a matched question. `run` calls the read tool the way the pipeline does, through
 * the caller's scoped data. Null when the tool could not answer, so the question takes the normal
 * route instead of showing an error.
 */
export async function answerLocalTemplate(
  question: LocalTemplateQuestion,
  run: (tool: string, input: Record<string, unknown>) => Promise<unknown>,
  env: { shell: AskShell; linkBase?: AskLinkBase },
): Promise<AnswerEnvelope | null> {
  if (env.shell === 'client') return null;
  let result: unknown;
  try {
    result = await run(question.tool, question.input);
  } catch (error) {
    console.error(`[ask-vcfo] local template ${question.key} failed`, error);
    return null;
  }
  if (!result || typeof result !== 'object' || 'error' in result) return null;
  const record = result as Record<string, unknown>;
  const count = question.tool === 'getFirmPulse' ? Number(record.activeProjects) : Number(record.count);
  if (!Number.isFinite(count)) return null;
  const blocks = blocksFromToolResult(question.tool, question.input, result, env.shell, env.linkBase);
  return {
    line: count > 0 ? question.say(count, record) : question.none,
    citations: [{ id: question.tool, label: 'Live project data' }],
    actions: [],
    origin: 'deterministic',
    depth: 'normal',
    ...(blocks && blocks.length > 0 ? { blocks } : {}),
    ...(question.link ? { links: [question.link] } : {}),
  };
}
