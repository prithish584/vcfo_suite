import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { getAgentSettings } from '@/db/repositories/agent-settings';
import { listAuditEvents, recordAuditEvent } from '@/db/repositories/audit-events';
import { getSubjectInputs } from '@/db/repositories/compliance-inputs';
import { assertEngagementAccess } from '@/db/repositories/engagements';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';
import { gstAssistPayload, saveGstResult } from '@/lib/registrations/gst-assist';
import {
  confirmCall,
  firmAgentConfig,
  FirmAgentsError,
  interruptSession,
  readTurn,
  resolveAgent,
  resolvePlace,
  sendText,
  sessionMetadata,
  startSession,
  VCFO_SOURCE_TAG,
  withFirmClient,
} from './client';
import { agentCodeFor, FIRM_AGENT_LABEL, firmAgentBlockedNote, subjectKeyOf, type FirmAgentCode, type FirmAgentSubject } from './config';
import { gateOfCall, mayAllow, PERSON_GATE_LABEL, PERSON_STEP_DENY_MESSAGE, waitingForPerson, type PersonGate } from './gates';
import { buildPacket, carryOnMessage, type PacketInput } from './packet';
import { lastJsonBlock, readReturnResult, type ReturnResult } from './result';
import type { TurnState } from './turn';

/**
 * RUN ON PORTAL (Plan A). One run is one session on the firm's Claude console. VCFO Suite keeps no
 * table for it: the session carries its own tags (source, engagement, subject, who started it), and
 * an audit event `firm_agent.started` holds the session id so the card finds the latest run. A
 * deployment needs no migration; it needs only the API key.
 */

export const STARTED_ACTION = 'firm_agent.started';
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;

export type FirmRunOutcome<T> = { ok: true; value: T } | { ok: false; status: number; error: string; message?: string };

const fail = <T>(status: number, error: string, message?: string): FirmRunOutcome<T> => ({ ok: false, status, error, ...(message ? { message } : {}) });

function fromError<T>(err: unknown): FirmRunOutcome<T> {
  if (err instanceof FirmAgentsError) {
    const status = err.code === 'not_configured' || err.code === 'off' ? 503 : err.code === 'unauthorized' ? 502 : err.code === 'no_agent' || err.code === 'no_environment' ? 424 : 502;
    return fail(status, err.code, err.message);
  }
  const status = (err as { status?: unknown } | null)?.status;
  if (status === 404) return fail(404, 'not_found');
  console.warn('[firm-agents] call failed', err instanceof Error ? err.message : err);
  return fail(502, 'unreachable', 'The Claude console could not be reached. Try again.');
}

async function agentsStopped(ctx: AuthContext): Promise<boolean> {
  try {
    return (await getAgentSettings(ctx)).killSwitch;
  } catch {
    // A role that may not read the settings may not run an agent either.
    return true;
  }
}

/* ------------------------------------------------------------------------ status */

export interface FirmAgentStatus {
  configured: boolean;
  note: string | null;
  agentCode: FirmAgentCode | null;
  agentLabel: string | null;
  liveViewUrl: string | null;
  missingSettings: string[];
  latestSessionId: string | null;
}

/** What the card shows before anything runs. Reads no secret and calls nothing outside the app. */
export async function firmAgentStatus(ctx: AuthContext, engagementId: string, subject: FirmAgentSubject): Promise<FirmRunOutcome<FirmAgentStatus>> {
  const access = await assertEngagementAccess(ctx, engagementId);
  if (access.ok === false) return 'notFound' in access ? fail(404, 'not_found') : fail(403, 'forbidden');
  const config = firmAgentConfig();
  const code = agentCodeFor(subject);
  const stopped = await agentsStopped(ctx);
  return {
    ok: true,
    value: {
      configured: config.configured && !stopped,
      note: stopped ? 'Every agent is stopped by the kill switch in Settings > Agents.' : firmAgentBlockedNote(config),
      agentCode: code,
      agentLabel: code ? FIRM_AGENT_LABEL[code] : null,
      liveViewUrl: config.liveViewUrl,
      missingSettings: config.missing,
      latestSessionId: code ? await latestSessionId(ctx, access.dbId, subjectKeyOf(subject)) : null,
    },
  };
}

async function latestSessionId(ctx: AuthContext, engagementDbId: string, subjectKey: string): Promise<string | null> {
  const rows = await listAuditEvents(ctx, { engagementId: engagementDbId, action: STARTED_ACTION, limit: 50 });
  for (const row of rows) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.subjectKey === subjectKey && typeof meta.sessionId === 'string' && SESSION_ID.test(meta.sessionId)) return meta.sessionId;
  }
  return null;
}

/* ------------------------------------------------------------------------- start */

async function packetFor(ctx: AuthContext, engagementId: string, companyName: string, code: FirmAgentCode, subject: FirmAgentSubject): Promise<FirmRunOutcome<string>> {
  if (subject.kind === 'registration' && subject.stepId === 'reg-4') {
    const built = await gstAssistPayload(ctx, engagementId);
    if (built.ok === false) return fail(built.status, built.error);
    const p = built.payload;
    const input: PacketInput = {
      agentCode: code,
      task: 'New GST registration (Form GST REG-01)',
      companyName: p.companyName || companyName,
      values: { profile: p.profile, fields: p.fields },
      documents: p.documents.map((d) => ({ label: d.label, fileName: d.fileName, portalLimitKb: d.portalLimitKb })),
      missing: p.missing.map((m) => ({ label: m.label, where: m.where, required: m.required })),
      notes: p.notes.map((n) => n.note).slice(0, 20),
      resultExample: { form: 'gst-reg-01', arn: 'AA…', arnDate: 'YYYY-MM-DD', status: 'Submitted' },
    };
    return { ok: true, value: buildPacket(input) };
  }
  const kind = subject.kind;
  const key = subject.kind === 'registration' ? subject.stepId : subject.instanceId;
  const inputs = await getSubjectInputs(ctx, { engagementId, kind, key });
  const fields = [...(inputs?.client ?? []), ...(inputs?.sbc ?? [])];
  const values = Object.fromEntries(fields.filter((f) => f.value).map((f) => [f.label, f.value]));
  const missing = [
    ...fields.filter((f) => !f.value).map((f) => ({ label: f.label, required: true })),
    ...(inputs?.docs ?? []).filter((d) => d.status !== 'Accepted').map((d) => ({ label: d.label, where: `document ${d.status.toLowerCase()}`, required: true })),
    ...(inputs?.needs ?? []).map((n) => ({ label: n, required: true })),
  ];
  const documents = (inputs?.docs ?? []).filter((d) => d.status === 'Accepted').map((d) => ({ label: d.label, fileName: d.files[0]?.name ?? null }));
  return {
    ok: true,
    value: buildPacket({
      agentCode: code,
      task: FIRM_AGENT_LABEL[code],
      companyName,
      period: subject.kind === 'obligation' ? subject.instanceId : null,
      values,
      documents,
      missing,
      resultExample: { arn: 'AA…', challan: 'CPIN or CIN if paid', status: 'Filed', filedOn: 'YYYY-MM-DD' },
    }),
  };
}

export async function startFirmAgentRun(ctx: AuthContext, engagementId: string, subject: FirmAgentSubject): Promise<FirmRunOutcome<{ sessionId: string }>> {
  const access = await assertEngagementAccess(ctx, engagementId);
  if (access.ok === false) return 'notFound' in access ? fail(404, 'not_found') : fail(403, 'forbidden');
  const code = agentCodeFor(subject);
  if (!code) return fail(400, 'no_agent_for_subject', 'Firm OS has no agent for this card yet.');
  if (await agentsStopped(ctx)) return fail(423, 'agents_stopped', 'Every agent is stopped by the kill switch in Settings > Agents.');
  const blocked = firmAgentBlockedNote(firmAgentConfig());
  if (blocked) return fail(503, 'not_configured', blocked);

  if (subject.kind === 'registration') {
    const { isRegistrationScopedOff } = await import('@/db/repositories/client-scope');
    if (await isRegistrationScopedOff(access.dbId, subject.stepId)) return fail(409, 'scope_off', "This registration is turned off on the client's Scope tab.");
  }
  const companyName = access.row.companyName;
  const packet = await packetFor(ctx, engagementId, companyName, code, subject);
  if (packet.ok === false) return packet;
  const subjectKey = subjectKeyOf(subject);
  try {
    const sessionId = await withFirmClient(async (client, config) => {
      const agent = await resolveAgent(client, config, code);
      const place = await resolvePlace(client, config);
      return startSession(client, {
        agentId: agent.id,
        environmentId: place.environmentId,
        vaultIds: place.vaultIds,
        title: `VCFO Suite · ${code} · ${companyName}`,
        metadata: { source: VCFO_SOURCE_TAG, engagement: access.dbId, subject: subjectKey, user: ctx.userId },
        text: packet.value,
      });
    });
    await recordAuditEvent(ctx, {
      engagementId: access.dbId,
      action: STARTED_ACTION,
      summary: `Started the Firm OS ${code} agent (${FIRM_AGENT_LABEL[code]}) on the portal`,
      metadata: { sessionId, agentCode: code, subjectKey },
    });
    return { ok: true, value: { sessionId } };
  } catch (err) {
    return fromError(err);
  }
}

/* -------------------------------------------------------------------------- read */

export interface FirmRunPendingCall {
  id: string;
  tool: string;
  connector: string | null;
  input: string;
  gate: PersonGate | null;
  /** False for a person's step (sign-in, captcha, OTP, Aadhaar, signing, payment, submit). */
  mayAllow: boolean;
}

export interface FirmRunView {
  sessionId: string;
  engagementId: string;
  subjectKey: string;
  state: TurnState;
  /** The card's one line on where the run stands. */
  label: string;
  reply: string;
  problem: string | null;
  pending: FirmRunPendingCall[];
  /** The agent ended its turn to hand a step to the person. */
  yourTurn: { gate: PersonGate | null; label: string } | null;
  /** The JSON block the agent ended with, when it did. */
  result: { kind: 'gst-reg-01'; body: Record<string, unknown> } | { kind: 'return'; body: ReturnResult } | null;
}

/** Checks the session is one VCFO Suite started for a client this person may open. */
async function ownedSession(ctx: AuthContext, sessionId: string): Promise<FirmRunOutcome<{ engagementDbId: string; subjectKey: string }>> {
  if (!SESSION_ID.test(sessionId)) return fail(400, 'invalid_session');
  try {
    const meta = await withFirmClient((client) => sessionMetadata(client, sessionId));
    if (meta.source !== VCFO_SOURCE_TAG || !meta.engagement || !meta.subject) return fail(404, 'not_found');
    const access = await assertEngagementAccess(ctx, meta.engagement);
    if (access.ok === false) return 'notFound' in access ? fail(404, 'not_found') : fail(403, 'forbidden');
    return { ok: true, value: { engagementDbId: access.dbId, subjectKey: meta.subject } };
  } catch (err) {
    return fromError(err);
  }
}

function labelOf(state: TurnState, yourTurn: FirmRunView['yourTurn'], pending: FirmRunPendingCall[], hasResult: boolean): string {
  if (state === 'failed') return 'Stopped';
  if (state === 'running') return 'Working in the live browser';
  if (state === 'needs_approval') return pending.length === 1 ? 'Asks your yes for one step' : `Asks your yes for ${pending.length} steps`;
  if (yourTurn) return `Your turn: ${yourTurn.label.toLowerCase()}`;
  return hasResult ? 'Finished: check and save the result' : 'Waiting for you';
}

export async function readFirmAgentRun(ctx: AuthContext, sessionId: string): Promise<FirmRunOutcome<FirmRunView>> {
  const owned = await ownedSession(ctx, sessionId);
  if (owned.ok === false) return owned;
  try {
    const turn = await withFirmClient((client) => readTurn(client, sessionId));
    const pending = turn.pending.map((c) => ({ id: c.id, tool: c.tool, connector: c.connector, input: c.input, gate: gateOfCall(c), mayAllow: mayAllow(c) }));
    const handOver = turn.state === 'completed' ? waitingForPerson(turn.reply) : { waiting: false, gate: null };
    const yourTurn = handOver.waiting ? { gate: handOver.gate, label: handOver.gate ? PERSON_GATE_LABEL[handOver.gate] : 'Do your step' } : null;
    const block = turn.state === 'completed' ? lastJsonBlock(turn.reply) : null;
    const isReg = owned.value.subjectKey === 'registration:reg-4';
    const returnResult = !isReg ? readReturnResult(block) : null;
    const result: FirmRunView['result'] =
      block && isReg && block.form === 'gst-reg-01' ? { kind: 'gst-reg-01', body: block } : returnResult ? { kind: 'return', body: returnResult } : null;
    return {
      ok: true,
      value: {
        sessionId,
        engagementId: appEngagementId(owned.value.engagementDbId),
        subjectKey: owned.value.subjectKey,
        state: turn.state,
        label: labelOf(turn.state, yourTurn, pending, result !== null),
        reply: turn.reply.slice(-8_000),
        problem: turn.problem,
        pending,
        yourTurn,
        result,
      },
    };
  } catch (err) {
    return fromError(err);
  }
}

/* --------------------------------------------------------------------------- act */

export type FirmRunAction =
  | { action: 'allow' | 'deny'; callId: string }
  | { action: 'carry_on'; note?: string }
  | { action: 'stop' }
  | { action: 'save' };

export async function actOnFirmAgentRun(ctx: AuthContext, sessionId: string, act: FirmRunAction): Promise<FirmRunOutcome<{ done: string; changed?: string[] }>> {
  const owned = await ownedSession(ctx, sessionId);
  if (owned.ok === false) return owned;
  const { engagementDbId, subjectKey } = owned.value;
  const audit = (action: string, summary: string, metadata: Record<string, unknown> = {}) =>
    recordAuditEvent(ctx, { engagementId: engagementDbId, action, summary, metadata: { sessionId, subjectKey, ...metadata } });

  try {
    if (act.action === 'allow' || act.action === 'deny') {
      const turn = await withFirmClient((client) => readTurn(client, sessionId));
      const call = turn.pending.find((c) => c.id === act.callId);
      if (!call) return fail(409, 'call_not_pending', 'That step is no longer waiting for an answer.');
      if (act.action === 'allow' && !mayAllow(call)) {
        return fail(403, 'person_step', 'A person does this step in the live browser. The agent may not do it, even with a yes.');
      }
      if (await agentsStopped(ctx)) return fail(423, 'agents_stopped');
      const denyMessage = mayAllow(call) ? 'Declined by the person in VCFO Suite. Stop and say in one line what you need instead.' : PERSON_STEP_DENY_MESSAGE;
      await withFirmClient((client) => confirmCall(client, sessionId, call, act.action === 'allow', denyMessage));
      await audit(`firm_agent.${act.action}`, `${act.action === 'allow' ? 'Allowed' : 'Declined'} the agent's step ${call.tool}`, { tool: call.tool });
      return { ok: true, value: { done: act.action } };
    }
    if (act.action === 'carry_on') {
      if (await agentsStopped(ctx)) return fail(423, 'agents_stopped');
      await withFirmClient((client) => sendText(client, sessionId, carryOnMessage(act.note)));
      await audit('firm_agent.carry_on', 'Did their step in the live browser and let the agent carry on');
      return { ok: true, value: { done: 'carry_on' } };
    }
    if (act.action === 'stop') {
      await withFirmClient((client) => interruptSession(client, sessionId));
      await audit('firm_agent.stopped', 'Stopped the Firm OS agent');
      return { ok: true, value: { done: 'stop' } };
    }
    // save
    const read = await readFirmAgentRun(ctx, sessionId);
    if (read.ok === false) return read;
    const result = read.value.result;
    if (!result) return fail(409, 'no_result', 'The agent has not given a result to save yet.');
    if (result.kind === 'gst-reg-01') {
      const saved = await saveGstResult(ctx, engagementDbId, result.body);
      if (saved.ok === false) return fail(saved.status, saved.error);
      await audit('firm_agent.saved', 'Saved the GST registration result from the Firm OS agent', { changed: saved.changed });
      return { ok: true, value: { done: 'save', changed: saved.changed } };
    }
    await audit('firm_agent.result', `Recorded the portal result${result.body.arn ? ` (ARN ${result.body.arn})` : ''}`, { ...result.body });
    return { ok: true, value: { done: 'save' } };
  } catch (err) {
    return fromError(err);
  }
}
