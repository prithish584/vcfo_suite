import 'server-only';

import type { AuthContext } from '@/auth/guards';
import type { AnswerBlock } from '@/data/ask/blocks';
import type { AnswerEnvelope } from '@/data/ask/schema';
import type { AgentRunView } from '@/lib/agent-runs/contract';
import { getAgentRunView, listAgentRunViews } from '@/lib/agent-runs/runs';
import { findSubAgent } from '@/lib/assist-agents/catalog';
import { saveRequestCard } from '@/lib/ask/do/save-card';
import { pickSpecialist } from '@/lib/ask/memory/specialist';
import { agentRunBlockFromView, beforeFillBlock, MAX_RUN_BLOCKS } from '@/lib/ask/templates/from-agent-runs';
import { roleAppSegment } from '@/lib/auth-routes';
import type { ChangesetDraft } from '@/lib/ask/changeset/types';
import { TASK_FORM } from '@/lib/gstzen/types';
import type { ActionContext, AnyAction } from '../types';
import { checkStart, type AgentStartInput } from './index';
import { loginLabelFromText, matchRuns, periodFromText } from './match';

/**
 * The chat side of the agent actions (Phase 4, D1). The action picker hands a plain request here
 * once the small model has named an `agents.*` action and copied the company and the agent's name
 * as the person wrote them. Code finds the task and the run; the model never sees a run id.
 *
 *   agents.start                the Before I fill list as a checklist block, and the start card
 *   agents.cancel               the run's block, and a card: nothing stops until the person accepts
 *   agents.pause, agents.resume run at once (T1) and show the run as it is now
 *   agents.list, agents.status  the runs as blocks, drawn from their own views
 */

const line = (text: string, extra: Partial<AnswerEnvelope> = {}): AnswerEnvelope => ({
  line: text.slice(0, 1200),
  citations: [],
  actions: [],
  origin: 'work',
  depth: 'normal',
  ...extra,
});

/** Runs drawn as blocks, with the control room as the page of a run that has none of its own. */
function runBlocks(ctx: AuthContext, runs: readonly AgentRunView[]): AnswerBlock[] {
  const room = `/app/${roleAppSegment(ctx.role)}/assist-runs`;
  return runs.slice(0, MAX_RUN_BLOCKS).flatMap((run) => {
    const block = agentRunBlockFromView({ ...run, href: run.href ?? room });
    return block ? [block] : [];
  });
}

const withBlocks = (blocks: AnswerBlock[]) => (blocks.length > 0 ? { blocks } : {});

/** The task a request names ("GSTR-3B", "the SPICe+ Part A agent"), by the title the model copied, else the whole message. */
export function taskFromRequest(title: string, message: string): string | null {
  return (title.trim() ? pickSpecialist(title) : null) ?? pickSpecialist(message);
}

export type AgentStartPrep =
  | { kind: 'question'; text: string }
  | { kind: 'card'; input: AgentStartInput; draft: ChangesetDraft; blocks: AnswerBlock[]; say: (held: string | undefined) => string };

/**
 * The start card for a client the picker already found in the person's scope: which agent, the
 * period and login from the person's own words, the Before I fill list, and the card's one row.
 */
export async function prepareAgentStart(
  actx: ActionContext,
  action: AnyAction,
  req: { row: { id: string; companyName: string }; title: string; message: string },
): Promise<AgentStartPrep> {
  const taskId = taskFromRequest(req.title, req.message);
  const task = taskId ? findSubAgent(taskId) : undefined;
  if (!task) return { kind: 'question', text: 'Which agent should I start? Name the form, for example GSTR-3B or SPICe+ Part A.' };
  const today = new Date(actx.now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const form = TASK_FORM[task.id];
  const period = form ? periodFromText(req.message, form, today) : null;
  const login = loginLabelFromText(req.message);
  const input: AgentStartInput = {
    engagementId: req.row.id,
    taskId: task.id,
    ...(period ? { period } : {}),
    ...(login ? { portalLoginLabel: login } : {}),
  };
  const parsed = action.input.safeParse(input);
  if (!parsed.success) return { kind: 'question', text: `I need a little more before I can start this for ${req.row.companyName}.` };
  const { before, checked } = await checkStart(actx, parsed.data);
  const draft = await action.preview(actx, parsed.data);
  if (!before || !draft) return { kind: 'question', text: checked.heldReason ?? 'That client is not available.' };
  const list = beforeFillBlock(before.items, `Before I fill: ${before.agentName}`);
  const ready = before.items.filter((i) => i.status !== 'missing').length;
  const head = before.items.length > 0 ? `Before I fill: ${ready} of ${before.items.length} items are ready for ${before.agentName} on ${req.row.companyName}.` : `I can start ${before.agentName} for ${req.row.companyName}.`;
  const people =
    before.kind === 'gst'
      ? 'You give every OTP and pay any cash yourself; nothing is filed without your EVC.'
      : before.kind === 'session'
        ? 'You log in and type any captcha or OTP yourself, and you press Submit.'
        : 'It prepares what it can on a card; nothing is saved until you accept.';
  return {
    kind: 'card',
    input: parsed.data,
    draft,
    blocks: list ? [list] : [],
    say: (held) => (held ? `${head} It cannot start yet: ${held}` : `${head} Nothing starts until you accept the card. ${people}`),
  };
}

/** List, status, pause, resume and cancel from a plain request. */
export async function answerAgentControl(
  actx: ActionContext,
  action: AnyAction,
  req: { company: string; title: string; message: string },
): Promise<AnswerEnvelope> {
  const { auth: ctx } = actx;
  const runs = await listAgentRunViews(ctx, { state: 'open', period: 'all', agent: null, search: '' }, actx.now);
  const taskId = taskFromRequest(req.title, req.message);
  const chat = !taskId && /\b(chat|ask vcfo)\b/i.test(`${req.title} ${req.message}`);
  const matched = matchRuns(runs, { company: req.company, taskId, chat });
  const about = [taskId ? findSubAgent(taskId)?.form : null, req.company.trim() || null].filter(Boolean).join(' for ');

  if (action.name === 'agents.list') {
    const shown = matched;
    if (shown.length === 0) return line(about ? `No agent run is open for ${about}.` : 'No agent runs are open.');
    return line(`${shown.length} agent run${shown.length === 1 ? ' is' : 's are'} open${about ? ` for ${about}` : ''}, newest first.`, withBlocks(runBlocks(ctx, shown)));
  }

  if (matched.length === 0) return line(about ? `I cannot find an open agent run for ${about}.` : 'No agent runs are open.');
  if (matched.length > 1) {
    return line(`${matched.length} runs are open${about ? ` for ${about}` : ''}. Which one do you mean? Name the agent and the client.`, withBlocks(runBlocks(ctx, matched)));
  }
  const run = matched[0]!;
  const input = { runId: run.id };

  if (action.name === 'agents.status') return line(`${run.agentName}${run.companyName ? ` for ${run.companyName}` : ''}: ${run.label}.`, withBlocks(runBlocks(ctx, [run])));

  if (action.name === 'agents.pause' || action.name === 'agents.resume') {
    const out = await action.execute(actx, input);
    const now = (await getAgentRunView(ctx, run.id).catch(() => null)) ?? run;
    return line(out.ok === false ? out.error : out.summary, withBlocks(runBlocks(ctx, [now])));
  }

  // agents.cancel: a card first. Nothing stops until the person accepts it.
  const draft = await action.preview(actx, input);
  if (!draft || draft.rows.length === 0) return line('There is nothing to stop.');
  const changesetId = await saveRequestCard(ctx, draft, actx.conversationId, actx.now);
  if (!changesetId) return line('That client is not available.');
  const held = draft.rows.find((r) => r.heldReason)?.heldReason;
  return line(held ? `This run cannot be stopped: ${held}` : `Stop ${run.agentName}${run.companyName ? ` for ${run.companyName}` : ''}? It stops only when you accept the card, and it cannot be carried on afterwards.`, {
    changesetId,
    ...withBlocks(runBlocks(ctx, [run])),
  });
}
