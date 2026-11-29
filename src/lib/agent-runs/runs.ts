import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { AgentRunsOverviewForbiddenError, listAgentRunsOverview } from '@/db/repositories/agent-runs-overview';
import { getOwnAskRun } from '@/db/repositories/ask-runs';
import { AssistAgentAccessError, getAgentRun as getAssistAgentRun } from '@/db/repositories/assist-agent-runs';
import { GstAgentError } from '@/db/repositories/gst-agent-scope';
import { getGstReturnRun, toRunView } from '@/db/repositories/gst-returns';
import { getLiveSession, LiveBrowserAccessError } from '@/db/repositories/live-browser-sessions';
import { AskForbiddenError } from '@/lib/ask/access';
import type { AgentRunFilters } from '@/lib/card-agents/overview';
import { fromAgentRunItem, fromAskRun, fromAssistRun, fromGstRun, fromLiveSession } from './adapters';
import { parseAgentRunId, type AgentRunKind, type AgentRunView } from './contract';

/**
 * READ AGENT RUNS (Phase 4, A2) through the four tables' own repositories, so each kind keeps its
 * own scope rule:
 *   session, extension, gst — staff only, reached through the run's engagement (a lead the
 *     engagements they lead, a manager those they manage, firm admins every one);
 *   ask — the person's own agent runs only, whatever the role (`getOwnAskRun`).
 * A run out of scope reads as not found (null), exactly like a run that does not exist. A role the
 * table refuses outright (a client, the developer role) gets `AgentRunForbiddenError`.
 */

export class AgentRunForbiddenError extends Error {
  constructor(message = 'Not permitted to read agent runs') {
    super(message);
    this.name = 'AgentRunForbiddenError';
  }
}

/** A table's own refusal as the contract's: forbidden throws, not found reads as null. */
function asContractError(error: unknown): null {
  if (error instanceof LiveBrowserAccessError || error instanceof AssistAgentAccessError) {
    if (error.status === 403) throw new AgentRunForbiddenError();
    return null;
  }
  if (error instanceof GstAgentError) {
    if (error.status === 403) throw new AgentRunForbiddenError(error.message);
    return null;
  }
  if (error instanceof AskForbiddenError || error instanceof AgentRunsOverviewForbiddenError) throw new AgentRunForbiddenError(error.message);
  throw error;
}

/** Every run in the person's scope, in the control room's order, as run views. */
export async function listAgentRunViews(ctx: AuthContext, filters: AgentRunFilters, now = new Date()): Promise<AgentRunView[]> {
  try {
    const { runs } = await listAgentRunsOverview(ctx, filters, now);
    return runs.map(fromAgentRunItem);
  } catch (error) {
    asContractError(error);
    return [];
  }
}

/** The roles the three card-agent tables admit. Checked before any read, so a refusal never says whether a run exists. */
export const AGENT_RUN_STAFF: ReadonlySet<string> = new Set(['super_admin', 'admin', 'manager', 'intern']);

/** One run of a known kind and row id, read through its own repository; null when out of reach. */
export async function getAgentRunByKind(ctx: AuthContext, kind: AgentRunKind, rowId: string): Promise<AgentRunView | null> {
  if (kind !== 'ask' && !AGENT_RUN_STAFF.has(ctx.role)) throw new AgentRunForbiddenError();
  try {
    switch (kind) {
      case 'session': {
        const s = await getLiveSession(ctx, rowId);
        return s ? fromLiveSession(s) : null;
      }
      case 'extension': {
        const r = await getAssistAgentRun(ctx, rowId);
        return r ? fromAssistRun(r) : null;
      }
      case 'gst': {
        const row = await getGstReturnRun(ctx, rowId);
        return fromGstRun(await toRunView(row));
      }
      case 'ask': {
        const row = await getOwnAskRun(ctx, rowId);
        return row && row.kind === 'agent' ? fromAskRun(row, { startedBy: ctx.name || null }) : null;
      }
    }
  } catch (error) {
    return asContractError(error);
  }
}

/** One run by its contract id (`<kind>:<uuid>`); null for a malformed id or a run out of reach. */
export async function getAgentRunView(ctx: AuthContext, id: string): Promise<AgentRunView | null> {
  const parsed = parseAgentRunId(id);
  return parsed ? getAgentRunByKind(ctx, parsed.kind, parsed.rowId) : null;
}
