import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { assertSessionOwner, LiveBrowserAccessError } from '@/db/repositories/live-browser-sessions';
import { GstAgentError } from '@/db/repositories/gst-agent-scope';
import { cancelAgentRunByPerson } from '@/lib/ask/agent/cancel';
import { startAgentRun as startAskAgentRun } from '@/lib/ask/agent/run';
import { runReturnAction, startReturnRun } from '@/lib/gstzen/returns';
import type { GstForm } from '@/lib/gstzen/types';
import { BrokerUnavailable } from '@/lib/live-browser/broker-client';
import { startLiveSession, type StartLiveSessionInput } from '@/lib/live-browser/start';
import { stopLiveSession } from '@/lib/live-browser/stop';
import { LIVE_START_ERROR, type LiveSessionView } from '@/lib/live-browser/types';
import { fromGstRun, fromLiveSession } from './adapters';
import { controlBlockedReason, KIND_CONTROLS, parseAgentRunId, type AgentRunControl, type AgentRunKind, type AgentRunView } from './contract';
import { sendLiveControl, type LiveControlMessage } from './live-socket';
import { AgentRunForbiddenError, getAgentRunByKind } from './runs';

/**
 * UNIFORM CONTROLS (Phase 4, A3): `start`, `status`, `pause`, `resume` and `cancel` for every kind
 * of run, each through the kind's own existing path, so every check that path makes still holds:
 *
 *   kind       start                       pause / resume                    cancel
 *   session    startLiveSession (G11-G14,  the viewer socket's pause and     the Stop route's steps (broker
 *              G21, the hours cap)         resume message (live-socket.ts)   stop, end, audit)
 *   gst        startReturnRun              refused: a return moves one step  runReturnAction cancel
 *                                          per button press
 *   ask        startAgentRun (the chat)    refused: it waits at each card    cancelAgentRunByPerson (the row,
 *                                                                            the card, Inngest cancelOn)
 *   extension  refused: it runs in the person's own browser; only status works here.
 *
 * What a kind cannot do is refused with a reason a person can read (`KIND_CONTROLS`). The controls
 * never submit, never pay, and never type a login, captcha or OTP for anyone: a person still does
 * those on the portal, and every run stays attended (G12).
 */

export type ControlFailureCode = 'unsupported' | 'blocked' | 'not_found' | 'forbidden' | 'unavailable' | 'refused';

export type ControlResult =
  | { ok: true; control: AgentRunControl; run: AgentRunView | null; note?: string }
  | { ok: false; control: AgentRunControl; code: ControlFailureCode; reason: string; status: number };

export type AgentRunStartInput =
  | ({ kind: 'session' } & StartLiveSessionInput)
  | { kind: 'gst'; engagementId: string; form: GstForm; period: string }
  | { kind: 'ask'; conversationId: string; message: string; engagementId?: string | null; onScreen?: string | null; /** The catalog task id of the specialist (D3); `startAgentRun` falls back to `pickSpecialist`. */ agentId?: string | null }
  | { kind: 'extension' };

/** The existing paths the controls call. A test swaps them for fakes. */
export interface ControlDeps {
  readRun: (ctx: AuthContext, kind: AgentRunKind, rowId: string) => Promise<AgentRunView | null>;
  startLive: typeof startLiveSession;
  startGst: typeof startReturnRun;
  cancelGst: (ctx: AuthContext, runId: string) => Promise<unknown>;
  startAsk: typeof startAskAgentRun;
  cancelAsk: typeof cancelAgentRunByPerson;
  /** Owner, or an admin or manager in scope; throws `LiveBrowserAccessError`. */
  liveOwner: (ctx: AuthContext, sessionId: string) => Promise<LiveSessionView>;
  liveStop: (ctx: AuthContext, session: LiveSessionView) => Promise<void>;
  liveSend: (ctx: AuthContext, sessionId: string, message: LiveControlMessage) => Promise<{ confirmed: boolean }>;
}

export const defaultControlDeps: ControlDeps = {
  readRun: getAgentRunByKind,
  startLive: startLiveSession,
  startGst: startReturnRun,
  cancelGst: (ctx, runId) => runReturnAction(ctx, runId, { action: 'cancel' }),
  startAsk: startAskAgentRun,
  cancelAsk: cancelAgentRunByPerson,
  liveOwner: assertSessionOwner,
  liveStop: stopLiveSession,
  liveSend: (ctx, sessionId, message) => sendLiveControl(sessionId, ctx.userId, message),
};

const fail = (control: AgentRunControl, code: ControlFailureCode, reason: string, status: number): ControlResult => ({ ok: false, control, code, reason, status });

const NOT_FOUND = 'That run is not in your list.';
const FORBIDDEN = 'You cannot control agent runs.';

/** A path's own error, as a refusal the chat can say. Unknown errors are thrown on. */
function fromError(control: AgentRunControl, error: unknown): ControlResult {
  if (error instanceof AgentRunForbiddenError) return fail(control, 'forbidden', FORBIDDEN, 403);
  if (error instanceof LiveBrowserAccessError) {
    if (error.status === 404) return fail(control, 'not_found', NOT_FOUND, 404);
    if (error.status === 403) return fail(control, 'forbidden', 'Only the person who started this session, or an admin or manager, can do that.', 403);
    return fail(control, 'blocked', 'This session has already ended.', 409);
  }
  if (error instanceof GstAgentError) {
    if (error.status === 404) return fail(control, 'not_found', NOT_FOUND, 404);
    if (error.status === 403) return fail(control, 'forbidden', error.message, 403);
    if (error.status === 503) return fail(control, 'unavailable', error.message, 503);
    return fail(control, 'refused', error.message, error.status);
  }
  if (error instanceof BrokerUnavailable) return fail(control, 'unavailable', 'The live browser did not answer. Try again in a minute, or use the controls on the live session page.', 503);
  throw error;
}

export function createAgentRunControls(deps: ControlDeps = defaultControlDeps) {
  /** The run, read through its own repository, or a refusal. */
  async function load(ctx: AuthContext, id: string, control: AgentRunControl): Promise<AgentRunView | ControlResult> {
    const parsed = parseAgentRunId(id);
    if (!parsed) return fail(control, 'not_found', NOT_FOUND, 404);
    try {
      const run = await deps.readRun(ctx, parsed.kind, parsed.rowId);
      return run ?? fail(control, 'not_found', NOT_FOUND, 404);
    } catch (error) {
      return fromError(control, error);
    }
  }

  /** Reads the run again after a control, so the answer shows where it is now. */
  async function reread(ctx: AuthContext, run: AgentRunView): Promise<AgentRunView | null> {
    return deps.readRun(ctx, run.kind, run.rowId).catch(() => null);
  }

  /** The shared checks of pause, resume and cancel: the run exists for this person, and the control fits its kind and status. */
  async function guarded(ctx: AuthContext, id: string, control: Exclude<AgentRunControl, 'start' | 'status'>): Promise<AgentRunView | ControlResult> {
    const run = await load(ctx, id, control);
    if ('ok' in run) return run;
    const blocked = controlBlockedReason(run.kind, run.status, control);
    if (blocked) return fail(control, KIND_CONTROLS[run.kind][control] === true ? 'blocked' : 'unsupported', blocked, 409);
    return run;
  }

  async function status(ctx: AuthContext, id: string): Promise<ControlResult> {
    const run = await load(ctx, id, 'status');
    return 'ok' in run ? run : { ok: true, control: 'status', run };
  }

  async function start(ctx: AuthContext, input: AgentRunStartInput): Promise<ControlResult> {
    const can = KIND_CONTROLS[input.kind].start;
    if (can !== true) return fail('start', 'unsupported', can, 409);
    try {
      switch (input.kind) {
        case 'session': {
          const { kind: _kind, ...body } = input;
          const res = await deps.startLive(ctx, body);
          if (res.status !== 201 || res.body.ok !== true) {
            const error = typeof res.body.error === 'string' ? res.body.error : 'browser_start_failed';
            return fail('start', res.status === 403 || res.status === 423 ? 'forbidden' : 'refused', LIVE_START_ERROR[error] ?? 'The live browser could not start.', res.status);
          }
          const session = res.body.session as LiveSessionView;
          return { ok: true, control: 'start', run: fromLiveSession(session), note: 'The portal is opening. Log in and type any captcha or OTP yourself; the agent fills only what you approved.' };
        }
        case 'gst': {
          const bundle = await deps.startGst(ctx, { engagementId: input.engagementId, form: input.form, period: input.period });
          return { ok: true, control: 'start', run: fromGstRun(bundle.run), note: 'You give every OTP and pay any cash yourself; nothing is filed without your EVC.' };
        }
        case 'ask': {
          const answer = await deps.startAsk(ctx, { conversationId: input.conversationId, message: input.message, engagementId: input.engagementId ?? null, onScreen: input.onScreen ?? null, agentId: input.agentId ?? null });
          if (!answer) return fail('start', 'unsupported', 'The Ask VCFO agent is not switched on for you.', 409);
          if (!answer.runId) return fail('start', 'refused', answer.line, 409);
          const run = await deps.readRun(ctx, 'ask', answer.runId).catch(() => null);
          if (run?.status === 'failed') return fail('start', 'unavailable', answer.line, 503);
          return { ok: true, control: 'start', run, note: answer.line };
        }
      }
    } catch (error) {
      return fromError('start', error);
    }
  }

  async function liveMessage(ctx: AuthContext, id: string, control: 'pause' | 'resume'): Promise<ControlResult> {
    const run = await guarded(ctx, id, control);
    if ('ok' in run) return run;
    try {
      await deps.liveOwner(ctx, run.rowId);
      const sent = await deps.liveSend(ctx, run.rowId, { t: control });
      const now = await reread(ctx, run);
      const note =
        control === 'pause'
          ? 'Paused. The agent holds between fields until someone resumes it.'
          : 'Resumed. The agent fills only while someone watches the session; open it to let it carry on.';
      return { ok: true, control, run: now ?? run, note: sent.confirmed ? note : `${note} The live browser has not confirmed it yet.` };
    } catch (error) {
      return fromError(control, error);
    }
  }

  async function pause(ctx: AuthContext, id: string): Promise<ControlResult> {
    return liveMessage(ctx, id, 'pause');
  }

  async function resume(ctx: AuthContext, id: string): Promise<ControlResult> {
    return liveMessage(ctx, id, 'resume');
  }

  async function cancel(ctx: AuthContext, id: string): Promise<ControlResult> {
    const run = await guarded(ctx, id, 'cancel');
    if ('ok' in run) return run;
    try {
      if (run.kind === 'session') {
        const session = await deps.liveOwner(ctx, run.rowId);
        if (session.open) await deps.liveStop(ctx, session);
      } else if (run.kind === 'gst') {
        await deps.cancelGst(ctx, run.rowId);
      } else if (run.kind === 'ask') {
        const out = await deps.cancelAsk(ctx, run.rowId);
        if (out !== 'cancelled') return fail('cancel', 'blocked', 'This run has already ended.', 409);
      }
      return { ok: true, control: 'cancel', run: (await reread(ctx, run)) ?? run };
    } catch (error) {
      return fromError('cancel', error);
    }
  }

  /** One control on one run by its contract id (`start` makes a new run: use `start`). */
  async function control(ctx: AuthContext, id: string, which: Exclude<AgentRunControl, 'start'>): Promise<ControlResult> {
    if (which === 'status') return status(ctx, id);
    if (which === 'pause') return pause(ctx, id);
    if (which === 'resume') return resume(ctx, id);
    return cancel(ctx, id);
  }

  return { start, status, pause, resume, cancel, control };
}

export type AgentRunControls = ReturnType<typeof createAgentRunControls>;

/** The controls over the real paths. */
export const agentRunControls: AgentRunControls = createAgentRunControls();
