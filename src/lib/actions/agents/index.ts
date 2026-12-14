import 'server-only';

import { z } from 'zod';
import { AGENT_RUN_STATUS_LABEL, isOpenAgentRunStatus, type AgentRunView } from '@/lib/agent-runs/contract';
import type { AgentRunControls, ControlResult } from '@/lib/agent-runs/controls';
import { getAgentRunView, listAgentRunViews } from '@/lib/agent-runs/runs';
import { approvedListSchema } from '@/lib/live-browser/approval-schema';
import { jsonTarget, loadEngagement, oneRow, recheckOf, STAFF_ROLES, unavailable } from '../shared';
import { defineAction, type ActionContext, type ActionResult, type AnyAction } from '../types';
import { beforeStart, workLabel, type BeforeStart } from './before-start';

/**
 * AGENTS FROM THE CHAT (Phase 4, D1): list, status, start, pause, resume and cancel any agent run,
 * through the one run contract (`src/lib/agent-runs/`). Every control goes through
 * `agentRunControls`, which calls each kind's own path, so every check that path makes still
 * holds: `startLiveSession`'s kill switch, route switch, recipe, host (G11), one session per login
 * (G21) and hours cap; the GSP gate for a GST return; the chat's own switch for an Ask run.
 *
 *   action          tier  why
 *   agents.list     T0    reads only
 *   agents.status   T0    reads only
 *   agents.pause    T1    reversible at once (resume), touches no business data
 *   agents.resume   T1    reversible at once (pause); the run still fills only while watched (G12)
 *   agents.start    T2    a person accepts the card first, with the Before I fill list on it
 *   agents.cancel   T2    cannot be undone, so a person accepts the card first
 *
 * Staff only: a client never sees these actions. Nothing here submits, pays, signs or types a login,
 * captcha or OTP; a person still does every one of those on the portal.
 */

/**
 * The controls, loaded on first use: they reach every kind's start path (the live browser, the GSP,
 * the chat's job queue), which the registry need not load just to list the actions.
 */
const controls = async (): Promise<AgentRunControls> => (await import('@/lib/agent-runs/controls')).agentRunControls;

/** The console-first try (GST_AGENTS_SOURCE), loaded on first use like the controls. */
const consoleFirst = async () => (await import('@/lib/firm-agents/prefer')).tryConsoleAgent;

const RUN_ID = z.string().trim().regex(/^(session|extension|gst|ask):[0-9a-f-]{36}$/i, 'Name one run');
const runInput = z.object({ runId: RUN_ID });
type RunInput = z.infer<typeof runInput>;

const result = (out: ControlResult, ok: (run: AgentRunView | null) => string): ActionResult =>
  out.ok === false ? { ok: false, error: out.reason } : { ok: true, summary: `${ok(out.run)}${out.note ? ` ${out.note}` : ''}`, ...(out.run?.href ? { href: out.run.href } : {}) };

const nameOf = (run: AgentRunView | null) => (run ? `${run.agentName}${run.companyName ? ` for ${run.companyName}` : ''}` : 'The run');

/** One run in a line: "GSTR-3B Agent for Kestrel Foods: your turn: consent OTP". */
export function runLine(run: AgentRunView): string {
  return `${nameOf(run)}: ${run.label.charAt(0).toLowerCase()}${run.label.slice(1)}`;
}

const list = defineAction({
  name: 'agents.list',
  description: 'List the agent runs that are open now (live portal sessions, VCFO Assist runs, GST returns, chat runs), with what each waits for.',
  input: z.object({ state: z.enum(['open', 'all']).optional() }),
  tier: 'T0',
  roles: STAFF_ROLES,
  preview: async () => null,
  async execute(actx, input) {
    const open = input.state !== 'all';
    const runs = await listAgentRunViews(actx.auth, { state: open ? 'open' : 'all', period: open ? 'all' : 'month', agent: null, search: '' }, actx.now);
    if (runs.length === 0) return { ok: true, summary: open ? 'No agent runs are open.' : 'No agent runs this month.' };
    return { ok: true, summary: `${runs.length} ${open ? 'open ' : ''}run${runs.length === 1 ? '' : 's'}: ${runs.slice(0, 5).map(runLine).join('; ')}.` };
  },
});

const status = defineAction({
  name: 'agents.status',
  description: 'Where one agent run stands: its status, progress and the step a person must take.',
  input: runInput,
  tier: 'T0',
  roles: STAFF_ROLES,
  preview: async () => null,
  async execute(actx, input) {
    return result(await (await controls()).status(actx.auth, input.runId), (run) => (run ? `${runLine(run)}.` : 'The run.'));
  },
});

const pause = defineAction({
  name: 'agents.pause',
  description: 'Pause one live portal session: the agent holds between fields until someone resumes it.',
  capability: 'Pause or resume a live portal session',
  input: runInput,
  tier: 'T1',
  roles: STAFF_ROLES,
  preview: async () => null,
  async execute(actx, input) {
    return result(await (await controls()).pause(actx.auth, input.runId), (run) => `${nameOf(run)}:`);
  },
});

const resume = defineAction({
  name: 'agents.resume',
  description: 'Resume one paused live portal session. It fills only while someone watches the session.',
  input: runInput,
  tier: 'T1',
  roles: STAFF_ROLES,
  preview: async () => null,
  async execute(actx, input) {
    return result(await (await controls()).resume(actx.auth, input.runId), (run) => `${nameOf(run)}:`);
  },
});

/* ----------------------------------------------------------------------------- cancel */

async function checkCancel(actx: ActionContext, input: RunInput) {
  const run = await getAgentRunView(actx.auth, input.runId).catch(() => null);
  if (!run) return { run: null, checked: unavailable('That run is not in your list.') };
  const open = isOpenAgentRunStatus(run.status);
  const can = run.controls.includes('cancel');
  const message = !open ? `This run has already ended (${AGENT_RUN_STATUS_LABEL[run.status].toLowerCase()}).` : !can ? 'This run cannot be stopped from here.' : undefined;
  return {
    run,
    checked: recheckOf([{ rule: 'run', ok: open && can, ...(message ? { message } : {}) }], {
      oldValue: run.rawStatus,
      value: 'cancelled',
      displayOld: run.label,
      displayNew: 'Stopped',
    }),
  };
}

const cancel = defineAction({
  name: 'agents.cancel',
  description: 'Stop one agent run for good. A stopped run cannot be carried on; a new run starts from the beginning.',
  capability: 'Stop an agent run',
  input: runInput,
  tier: 'T2',
  roles: STAFF_ROLES,
  async preview(actx, input) {
    const { run, checked } = await checkCancel(actx, input);
    const draft = oneRow({
      title: `Stop ${nameOf(run)}`,
      tier: 'T2',
      engagementId: run?.engagementId ?? '',
      action: 'agents.cancel',
      target: jsonTarget(input),
      label: run?.agentName ?? 'Agent run',
      checked,
    });
    // A chat run on no client has no engagement; the card then belongs to the person only.
    return { ...draft, engagementId: run?.engagementId ?? null };
  },
  recheck: async (actx, input) => (await checkCancel(actx, input)).checked,
  async execute(actx, input) {
    return result(await (await controls()).cancel(actx.auth, input.runId), (run) => `Stopped ${nameOf(run)}.`);
  },
});

/* ------------------------------------------------------------------------------ start */

const startInput = z.object({
  engagementId: z.string().trim().min(1).max(80),
  /** The catalog task (`gstr-3b`, `spice-a`). */
  taskId: z.string().trim().min(1).max(40),
  /** GST returns: `MMYYYY`; the card's default (last month, or the last financial year) when left out. */
  period: z.string().regex(/^\d{6}$/).optional(),
  /** G14: the portal login the person uses, a user id or label and never a password. Live sessions only. */
  portalLoginLabel: z.string().trim().min(1).max(120).optional(),
  /** Set by the card from the Before I fill read (G13, LB-05); leave it out. Any value given here is replaced. */
  approved: approvedListSchema.optional(),
});
export type AgentStartInput = z.infer<typeof startInput>;

const today = (now: Date) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/** The card's checks: the client in scope, the task known, the Before I fill list clear, and a login named for a live session. */
export async function checkStart(actx: ActionContext, input: AgentStartInput): Promise<{ before: BeforeStart | null; checked: ReturnType<typeof recheckOf> }> {
  const loaded = await loadEngagement(actx.auth, input.engagementId);
  if (!loaded) return { before: null, checked: unavailable() };
  const read = await beforeStart(actx.auth, { engagementId: input.engagementId, taskId: input.taskId, period: input.period ?? null, companyName: loaded.companyName, today: today(actx.now) });
  if (read.ok === false) return { before: null, checked: unavailable(read.reason) };
  const { before } = read;
  const missing = before.blocking.map((item) => ({ rule: 'before_fill', ok: false, message: `${item.label} is missing${item.where ? `: ${item.where}` : ''}.` }));
  const needsLogin = before.kind === 'session' && !input.portalLoginLabel;
  const ready = before.items.filter((i) => i.status !== 'missing').length;
  const shown = [
    workLabel(before),
    before.items.length > 0 ? `${ready} of ${before.items.length} ready` : null,
    before.typeOnPortal.length > 0 ? `${before.typeOnPortal.length} you type on the portal` : null,
    input.portalLoginLabel ? `login ${input.portalLoginLabel}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    before,
    checked: recheckOf(
      [
        { rule: 'scope', ok: true },
        ...missing,
        needsLogin ? { rule: 'login', ok: false, message: 'Say which portal login you are using (a user id or label, never a password), for example "with login kestrel-mca".' } : { rule: 'login', ok: true },
      ],
      { oldValue: '', value: shown || before.agentName, displayOld: '', displayNew: shown || before.agentName },
    ),
  };
}

const start = defineAction({
  name: 'agents.start',
  description:
    'Start one agent for one client: a live portal fill (SPICe+, AGILE-PRO-S and the other MCA forms), a GST return through the GSP (GSTR-1, GSTR-3B, GSTR-9, GSTR-9C), or a chat agent run for a task with no recipe yet. When GST_AGENTS_SOURCE=console, a GST task goes to the firm\'s console GST agent first. Shows the Before I fill list first.',
  capability: 'Start an agent for a client, after a Before I fill check',
  input: startInput,
  tier: 'T2',
  roles: STAFF_ROLES,
  async preview(actx, input) {
    const { before, checked } = await checkStart(actx, input);
    return oneRow({
      title: `Start ${before?.agentName ?? 'the agent'}${before ? ` for ${before.companyName}` : ''}`,
      tier: 'T2',
      engagementId: input.engagementId,
      action: 'agents.start',
      // G13 (LB-05): the card carries the approval table from its own read, never one from the input.
      target: jsonTarget({ ...input, ...(before?.period ? { period: before.period } : {}), approved: before?.kind === 'session' ? before.approved : undefined }),
      label: before?.agentName ?? 'Agent',
      checked,
    });
  },
  recheck: async (actx, input) => (await checkStart(actx, input)).checked,
  async execute(actx, input) {
    const { before, checked } = await checkStart(actx, input);
    if (!before || !checked.canApply) return { ok: false, error: checked.heldReason ?? 'This agent cannot start yet.' };
    const name = `${before.agentName} for ${before.companyName}`;
    // GST_AGENTS_SOURCE=console: the CEO's console agent first, this app's own agent as fallback.
    const tried = await (await consoleFirst())(actx.auth, { engagementId: input.engagementId, taskId: before.task.id, form: before.form ?? null, period: before.period ?? null });
    if (tried?.started) {
      return { ok: true, summary: `Started the console GST agent ${tried.code} (${tried.label}) for ${before.companyName}. Open the filing's Run on portal card to watch the live browser and do your own steps.` };
    }
    if (tried && tried.started === false && tried.fallBack === false) return { ok: false, error: tried.error };
    const note = tried && tried.started === false && tried.fallBack === true ? tried.note : null;
    let out: ControlResult;
    if (before.kind === 'session') {
      out = await (await controls()).start(actx.auth, {
        kind: 'session',
        engagementId: input.engagementId,
        taskId: before.task.id,
        portalLoginLabel: input.portalLoginLabel!,
        // Without a card (no approval), nothing is approved and every page waits for a confirm.
        approved: input.approved ?? [],
        ...(before.typeOnPortal.length > 0 ? { typeOnPortal: before.typeOnPortal } : {}),
      });
    } else if (before.kind === 'gst') {
      out = await (await controls()).start(actx.auth, { kind: 'gst', engagementId: input.engagementId, form: before.form!, period: before.period! });
    } else {
      if (!actx.conversationId) return { ok: false, error: 'Start this from the chat, so the agent has a conversation to report in.' };
      out = await (await controls()).start(actx.auth, {
        kind: 'ask',
        conversationId: actx.conversationId,
        message: `Prepare ${workLabel(before)} for ${before.companyName}.`,
        engagementId: input.engagementId,
        agentId: before.task.id,
      });
    }
    const done = result(out, () => `Started ${name}.`);
    return note && done.ok ? { ...done, summary: `${done.summary} ${note}` } : done;
  },
});

export const actions: AnyAction[] = [list, status, start, pause, resume, cancel];
