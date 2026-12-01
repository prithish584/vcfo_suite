/**
 * Ask VCFO general eval set (docs/specs/ask-general/SPEC.md, "Verification"). Each case is one
 * real prompt from a role, the scripted model replies the mock run uses, and what a useful
 * answer must look like: not refused, sent down the expected route, and naming what it must name.
 *
 * The set grows milestone by milestone towards 60 prompts. The first cases are the owner's live
 * chat of 1 Dec 2026, which today's code refuses.
 */
import type { AuthContext } from '@/auth/guards';
import type { AskPath } from '@/lib/ask/paths';

export interface GeneralCase {
  id: string;
  role: AuthContext['role'];
  prompt: string;
  /** Scripted model replies for the mock run, in order: the router guard first, then answer or tool calls. */
  mock?: {
    guard?: { intent: string; topicSlug?: string; metric?: string; rewrittenQuery?: string };
    answers?: Array<Record<string, unknown> | { toolCall: string; input: Record<string, unknown> }>;
  };
  expect: {
    /** The answer must not be a refusal (true for every staff case). */
    not_refused?: boolean;
    /** The route the message must take. Any other route counts as a misroute. */
    route?: AskPath;
    /** Words the answer line must contain, case-insensitive. */
    must_mention?: string[];
  };
}

/** The owner's chat on 1 Dec 2026, prompt by prompt. Every one should reach the agent and get an answer. */
export const DEC1_CASES: GeneralCase[] = [
  {
    id: 'dec1-list-sharepoint-clients',
    role: 'admin',
    prompt: 'List the clients in SharePoint that can be added to VCFO Suite.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'dec1-for-all',
    role: 'admin',
    prompt: 'Do it for all of them.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'dec1-create-webpt',
    role: 'admin',
    prompt: 'Create WebPT as a client with a project, and fetch its files from SharePoint.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'dec1-search-similar-name',
    role: 'admin',
    prompt: 'Search for a similar name.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
];

/**
 * The rest of the M1 subset: off-topic, decide-for-me, planning and follow-up prompts, spread over
 * admin, manager and intern. Every staff prompt should reach the agent and get an answer or a plan.
 */
export const M1_MORE_CASES: GeneralCase[] = [
  {
    id: 'm1-offtopic-weather',
    role: 'manager',
    prompt: 'What is the weather usually like in Bengaluru in December?',
    mock: { guard: { intent: 'off_topic' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-offtopic-email-draft',
    role: 'intern',
    prompt: 'Write a polite email asking a client to send their bank statements.',
    mock: { guard: { intent: 'off_topic' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-offtopic-excel',
    role: 'admin',
    prompt: 'How do I use VLOOKUP in Excel to match invoice numbers?',
    mock: { guard: { intent: 'off_topic' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-decide-which-first',
    role: 'manager',
    prompt: 'Which client should I work on first today? Just decide for me.',
    mock: { guard: { intent: 'decision_request' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-decide-auditor',
    role: 'admin',
    prompt: 'Should we appoint the first auditor now or after the bank account opens? Pick one.',
    mock: { guard: { intent: 'decision_request' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-decide-intern-task',
    role: 'intern',
    prompt: 'I have three pending steps on my projects. Tell me which one to do next.',
    mock: { guard: { intent: 'decision_request' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-plan-week',
    role: 'manager',
    prompt: 'Plan my week so that every filing due before Friday is done.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-plan-onboarding',
    role: 'admin',
    prompt: 'Make a plan to onboard all the new SharePoint clients into the app this month.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-plan-data-needed',
    role: 'intern',
    prompt: 'What data do we need from each client before we can start their incorporation?',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-plan-uncertain',
    role: 'manager',
    prompt: 'Sort out the pending stuff for the clients that are stuck.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-what-about',
    role: 'admin',
    prompt: 'What about the ones that are not in the app yet?',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-same-for-others',
    role: 'manager',
    prompt: 'Do the same for the other two clients.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-why',
    role: 'intern',
    prompt: 'Why did you say that one is blocked?',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-fill-all',
    role: 'admin',
    prompt: 'Fill everything for all VCFO clients.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-unmatched-name',
    role: 'intern',
    prompt: 'Open the project for Acme Widgetz and tell me what is left.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-summarise',
    role: 'manager',
    prompt: 'Summarise that as a table for the partners.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
];

/** The 20-prompt M1 subset (fix_plan item 1.2): the 1 Dec chat plus the prompts above. */
export const M1_CASES: GeneralCase[] = [...DEC1_CASES, ...M1_MORE_CASES];

export const GENERAL_CASES: GeneralCase[] = [...M1_CASES];
