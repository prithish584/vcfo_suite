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

export const GENERAL_CASES: GeneralCase[] = [...DEC1_CASES];
