import 'server-only';

import { isOpenAgentRunStatus } from '@/lib/agent-runs/contract';
import { listAgentRunViews } from '@/lib/agent-runs/runs';
import { roleAppSegment } from '@/lib/auth-routes';
import { AGENT_RUNS_TOOL } from '@/lib/ask/templates/from-agent-runs';
import { LIST_APPROVALS_INBOX_TOOL } from '../approvals-inbox';
import type { StaffAreaContext } from '../staff-areas';
import { numberArg, type AskTool } from '../types';

/**
 * AGENT READ TOOLS (Phase 4, D1): the runs in the caller's scope and the one approval inbox, so the
 * chat answers "what is running?" and "what needs my approval?" from the same lists as the control
 * room. Read-only. Every run is read through its own table's repository (`listAgentRunViews`): a
 * lead their engagements' runs, a manager the ones they manage, firm admins every one, and a chat
 * run only by its owner. A refused role gets an empty list. Results carry no value, OTP or login.
 */

export const LIST_AGENT_RUNS_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: AGENT_RUNS_TOOL,
    description:
      'The agent runs in the caller’s scope (live portal sessions, VCFO Assist runs, GST returns through the GSP, chat agent runs), open ones first, newest first, with status, what each waits for and the controls that make sense now. Use for "what is running", "which agents are working", "where is the GSTR-3B run".',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        state: { type: 'string', enum: ['open', 'all'], description: 'open (the default) or all runs this month' },
        limit: { type: 'integer', description: 'How many runs to return, 1 to 12' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  run: async ({ ctx, data }, input) => {
    const open = input.state !== 'all';
    const runs = await listAgentRunViews(ctx, { state: open ? 'open' : 'all', period: open ? 'all' : 'month', agent: null, search: '' }, data.now);
    // A run with no page of its own opens the control room.
    const room = `/app/${roleAppSegment(ctx.role)}/assist-runs`;
    const sorted = [...runs].sort((a, b) => Number(isOpenAgentRunStatus(b.status)) - Number(isOpenAgentRunStatus(a.status)));
    const top = sorted.slice(0, numberArg(input, 'limit', 6, 12)).map((run) => ({ ...run, href: run.href ?? room }));
    return { count: runs.length, open: runs.filter((r) => isOpenAgentRunStatus(r.status)).length, top };
  },
};

/** The two Phase 4 reads, in a fixed order for the cached tool list. */
export const AGENT_TOOLS: Readonly<Record<string, AskTool<StaffAreaContext>>> = {
  [LIST_APPROVALS_INBOX_TOOL.definition.name]: LIST_APPROVALS_INBOX_TOOL,
  [LIST_AGENT_RUNS_TOOL.definition.name]: LIST_AGENT_RUNS_TOOL,
};
