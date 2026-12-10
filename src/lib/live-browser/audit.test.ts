import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * B1 (docs/specs/ask-vcfo/phase4/fix_plan.md): live browser sessions write `audit_events` for
 * start, pause, resume, submit-ready, cancel and end, each once, with ids and statuses only.
 */

const recordAuditEvent = vi.fn();
const recordAuditEventOnce = vi.fn();
vi.mock('@/db/repositories/audit-events', () => ({
  recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a),
  recordAuditEventOnce: (...a: unknown[]) => recordAuditEventOnce(...a),
  // The live browser audit uses the variants that throw, so it can report a failed write (LB-13).
  recordAuditEventOrThrow: (...a: unknown[]) => recordAuditEvent(...a),
  recordAuditEventOnceOrThrow: (...a: unknown[]) => recordAuditEventOnce(...a),
}));

const systemGetLiveSession = vi.fn();
const systemApplySessionEventChange = vi.fn();
const systemSessionAuditActor = vi.fn();
const systemEndSession = vi.fn();
const assertSessionOwner = vi.fn();
vi.mock('@/db/repositories/live-browser-sessions', () => ({
  systemGetLiveSession: (...a: unknown[]) => systemGetLiveSession(...a),
  systemApplySessionEventChange: (...a: unknown[]) => systemApplySessionEventChange(...a),
  systemSessionAuditActor: (...a: unknown[]) => systemSessionAuditActor(...a),
  systemEndSession: (...a: unknown[]) => systemEndSession(...a),
  assertSessionOwner: (...a: unknown[]) => assertSessionOwner(...a),
  systemSessionOwnerContext: vi.fn(),
  systemSetSessionRun: vi.fn(),
}));
const requireAnyRole = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: (...a: unknown[]) => requireAnyRole(...a) }));
const brokerPost = vi.fn();
vi.mock('@/lib/live-browser/broker-client', () => ({ brokerPost: (...a: unknown[]) => brokerPost(...a) }));

const { liveSessionAuditKinds, liveAuditInput, liveAuditDedupeKey, auditLiveSession, auditLiveSessionChange, LIVE_AUDIT_FAILED } = await import('./audit');
const { handleLiveBrowserCallback } = await import('./callback');
const { POST: stop } = await import('../../../app/api/live-browser/sessions/[id]/stop/route');

const SID = '0a6c3a52-1f7e-4d55-9a07-1b2c3d4e5f60';
const owner = { userId: 'u-lead', email: 'lead@vcfo.local', name: 'Lead', role: 'intern' as const };
const manager = { userId: 'u-mgr', email: 'mgr@vcfo.local', name: 'Manager', role: 'manager' as const };

/** A full session row, including the fields the audit must never copy. */
function row(over: Record<string, unknown> = {}) {
  return {
    id: SID,
    engagementId: 'eng-1',
    taskId: 'spice-a',
    runId: 'run-1',
    startedBy: owner.userId,
    portalLoginLabel: 'director@example.com',
    progressText: 'Your turn: Type the OTP on the portal tab.',
    portalHost: 'www.mca.gov.in',
    egressIp: '10.0.0.1',
    status: 'running',
    gate: null,
    endReason: null,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  recordAuditEventOnce.mockResolvedValue(true);
  systemSessionAuditActor.mockResolvedValue(owner);
});

describe('which events one change means', () => {
  const k = (b: [string, string | null], a: [string, string | null]) => liveSessionAuditKinds({ status: b[0], gate: b[1] }, { status: a[0], gate: a[1] });
  it('maps each transition to its event', () => {
    expect(k(['running', null], ['paused', null])).toEqual(['pause']);
    expect(k(['paused', null], ['running', null])).toEqual(['resume']);
    expect(k(['running', 'CONFIRM'], ['your_turn', 'SUBMIT'])).toEqual(['submit_ready']);
    expect(k(['paused', null], ['your_turn', 'SUBMIT'])).toEqual(['resume', 'submit_ready']);
    expect(k(['running', null], ['cancelled', null])).toEqual(['cancel']);
    expect(k(['your_turn', 'SUBMIT'], ['done', null])).toEqual(['end']);
    expect(k(['running', null], ['failed', null])).toEqual(['end']);
    expect(k(['paused', null], ['expired', null])).toEqual(['end']);
  });
  it('means nothing when nothing moved or the session was already closed (a retried event)', () => {
    expect(k(['paused', null], ['paused', null])).toEqual([]);
    expect(k(['your_turn', 'SUBMIT'], ['your_turn', 'SUBMIT'])).toEqual([]);
    expect(k(['running', null], ['running', null])).toEqual([]);
    expect(k(['done', null], ['done', null])).toEqual([]);
    expect(k(['cancelled', null], ['cancelled', null])).toEqual([]);
    expect(k(['starting', null], ['ready', null])).toEqual([]);
  });
});

describe('the audit row', () => {
  it('holds ids, kind, status, end reason and source only', () => {
    const input = liveAuditInput(row({ status: 'failed', endReason: 'error' }), 'end', 'reaper');
    expect(input).toMatchObject({ engagementId: 'eng-1', action: 'live_browser.end', result: 'failed' });
    expect(input.metadata).toEqual({ sessionId: SID, taskId: 'spice-a', runId: 'run-1', kind: 'end', status: 'failed', endReason: 'error', source: 'reaper' });
    const text = JSON.stringify(input);
    for (const secret of ['director@example.com', 'OTP', 'mca.gov.in', '10.0.0.1']) expect(text).not.toContain(secret);
  });
  it('gives start and the one terminal event a dedupe key, and the repeatable ones none', () => {
    expect(liveAuditDedupeKey(SID, 'start')).toBe(`live_browser:${SID}:start`);
    expect(liveAuditDedupeKey(SID, 'cancel')).toBe(`live_browser:${SID}:end`);
    expect(liveAuditDedupeKey(SID, 'end')).toBe(`live_browser:${SID}:end`);
    expect(liveAuditDedupeKey(SID, 'pause')).toBeNull();
    expect(liveAuditDedupeKey(SID, 'submit_ready')).toBeNull();
  });
  it('writes keyed events once-only, others plainly, and never throws', async () => {
    await auditLiveSession(owner, row(), 'start', 'suite');
    expect(recordAuditEventOnce).toHaveBeenCalledWith(owner, expect.objectContaining({ action: 'live_browser.start' }), `live_browser:${SID}:start`);
    await auditLiveSession(owner, row({ status: 'paused' }), 'pause', 'broker');
    expect(recordAuditEvent).toHaveBeenCalledWith(owner, expect.objectContaining({ action: 'live_browser.pause' }));
    recordAuditEvent.mockRejectedValueOnce(new Error('db down'));
    await expect(auditLiveSession(owner, row(), 'resume', 'broker')).resolves.toBeUndefined();
    vi.clearAllMocks();
    await auditLiveSession(null, row(), 'resume', 'broker');
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });

  it('logs a failed write as an error with a fixed tag an alarm can match (LB-13)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    recordAuditEvent.mockRejectedValueOnce(new Error('db down'));
    await auditLiveSession(owner, row(), 'pause', 'broker');
    await auditLiveSession(null, row(), 'resume', 'broker');
    expect(error).toHaveBeenCalledTimes(2);
    const lines = error.mock.calls.map((c) => String(c[0]));
    expect(lines.every((l) => l.startsWith(LIVE_AUDIT_FAILED))).toBe(true);
    expect(lines[0]).toContain('"kind":"pause"');
    expect(lines[0]).toContain('db down');
    expect(lines[1]).toContain('no_actor');
    error.mockRestore();
  });
  it('writes nothing for no change', async () => {
    await auditLiveSessionChange(owner, null, 'suite');
    await auditLiveSessionChange(owner, { before: row(), after: row() }, 'suite');
    expect(recordAuditEvent).not.toHaveBeenCalled();
    expect(recordAuditEventOnce).not.toHaveBeenCalled();
  });
});

describe('the broker callback', () => {
  const event = (e: Record<string, unknown>) => handleLiveBrowserCallback({ op: 'event', sessionId: SID, demo: false, event: e });
  it('writes pause once, and nothing when the same event arrives again', async () => {
    systemGetLiveSession.mockResolvedValue(row());
    systemApplySessionEventChange.mockResolvedValueOnce({ before: row(), after: row({ status: 'paused' }) });
    await event({ status: 'paused' });
    systemApplySessionEventChange.mockResolvedValueOnce({ before: row({ status: 'paused' }), after: row({ status: 'paused' }) });
    await event({ status: 'paused' });
    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    expect(recordAuditEvent).toHaveBeenCalledWith(owner, expect.objectContaining({ action: 'live_browser.pause', metadata: expect.objectContaining({ source: 'broker' }) }));
  });
  it('writes resume and submit-ready, then the end as the session owner', async () => {
    systemGetLiveSession.mockResolvedValue(row());
    systemApplySessionEventChange.mockResolvedValueOnce({ before: row({ status: 'paused' }), after: row({ status: 'running' }) });
    await event({ status: 'running' });
    systemApplySessionEventChange.mockResolvedValueOnce({ before: row(), after: row({ status: 'your_turn', gate: 'SUBMIT' }) });
    await event({ status: 'your_turn', gate: 'SUBMIT' });
    systemApplySessionEventChange.mockResolvedValueOnce({ before: row({ status: 'your_turn', gate: 'SUBMIT' }), after: row({ status: 'done', endReason: 'done' }) });
    await event({ ended: 'done' });
    expect(recordAuditEvent.mock.calls.map((c) => (c[1] as { action: string }).action)).toEqual(['live_browser.resume', 'live_browser.submit_ready']);
    expect(recordAuditEventOnce).toHaveBeenCalledTimes(1);
    expect(recordAuditEventOnce).toHaveBeenCalledWith(owner, expect.objectContaining({ action: 'live_browser.end' }), `live_browser:${SID}:end`);
    expect(systemSessionAuditActor).toHaveBeenCalledTimes(3);
  });
  it('writes a viewer join as that viewer, with the role and no address (LB-13)', async () => {
    systemGetLiveSession.mockResolvedValue(row());
    systemApplySessionEventChange.mockResolvedValueOnce({ before: row(), after: row() });
    systemSessionAuditActor.mockImplementation(async (r: { startedBy: string }) => (r.startedBy === manager.userId ? manager : owner));
    await event({ viewer: { userId: manager.userId, role: 'watch', ip: '10.0.0.1', userAgent: 'Chrome' } });
    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    const [actor, input] = recordAuditEvent.mock.calls[0]!;
    expect(actor).toBe(manager);
    expect(input).toMatchObject({ engagementId: 'eng-1', action: 'live_browser.viewer_join', metadata: { sessionId: SID, kind: 'viewer_join', userId: manager.userId, role: 'watch', source: 'broker' } });
    expect(JSON.stringify(input)).not.toContain('10.0.0.1');
  });

  it('writes each control as the person who used it, and the auto fill as the approval (LB-13)', async () => {
    systemGetLiveSession.mockResolvedValue(row());
    systemApplySessionEventChange.mockResolvedValue({ before: row(), after: row() });
    await event({ control: { action: 'confirm', userId: owner.userId } });
    await event({ control: { action: 'confirm', userId: owner.userId, auto: true } });
    expect(recordAuditEvent.mock.calls.map((c) => [(c[1] as { action: string }).action, (c[1] as { metadata: Record<string, unknown> }).metadata])).toEqual([
      ['live_browser.control', expect.objectContaining({ kind: 'control', control: 'confirm', userId: owner.userId, auto: false })],
      ['live_browser.control', expect.objectContaining({ kind: 'control', control: 'confirm', userId: owner.userId, auto: true })],
    ]);
    expect(systemSessionAuditActor).toHaveBeenCalledWith({ startedBy: owner.userId });
  });

  it('logs, and writes nothing, when the viewer has no account any more (LB-13)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    systemGetLiveSession.mockResolvedValue(row());
    systemApplySessionEventChange.mockResolvedValueOnce({ before: row(), after: row() });
    systemSessionAuditActor.mockResolvedValueOnce(null);
    await event({ control: { action: 'pause', userId: 'gone-1' } });
    expect(recordAuditEvent).not.toHaveBeenCalled();
    expect(String(error.mock.calls[0]?.[0])).toContain(LIVE_AUDIT_FAILED);
    error.mockRestore();
  });

  it('does not look up an actor for a progress-only event', async () => {
    systemGetLiveSession.mockResolvedValue(row());
    systemApplySessionEventChange.mockResolvedValueOnce({ before: row(), after: row({ fieldsDone: 3 }) });
    await event({ fieldsDone: 3 });
    expect(systemSessionAuditActor).not.toHaveBeenCalled();
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });
});

describe('POST /api/live-browser/sessions/[id]/stop', () => {
  const post = () => stop(new Request('https://app.test/x', { method: 'POST' }), { params: Promise.resolve({ id: SID }) });
  it('writes the cancel as the person who pressed Stop, before the broker is told', async () => {
    requireAnyRole.mockResolvedValue({ ok: true, ctx: manager });
    assertSessionOwner.mockResolvedValue({ ...row(), open: true });
    const order: string[] = [];
    recordAuditEventOnce.mockImplementation(async () => {
      order.push('audit');
      return true;
    });
    brokerPost.mockImplementation(async () => {
      order.push('broker');
      return { status: 200, json: { ok: true } };
    });
    // The broker's end callback closed it during the stop, so Suite's own end finds it closed.
    systemEndSession.mockResolvedValue(null);
    expect((await post()).status).toBe(200);
    expect(order).toEqual(['audit', 'broker']);
    expect(recordAuditEventOnce).toHaveBeenCalledTimes(1);
    expect(recordAuditEventOnce).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ action: 'live_browser.cancel', metadata: expect.objectContaining({ status: 'cancelled', endReason: 'cancelled', source: 'suite' }) }),
      `live_browser:${SID}:end`,
    );
  });
  it('writes nothing for a session that is already closed', async () => {
    requireAnyRole.mockResolvedValue({ ok: true, ctx: manager });
    assertSessionOwner.mockResolvedValue({ ...row({ status: 'done' }), open: false });
    expect((await post()).status).toBe(200);
    expect(recordAuditEventOnce).not.toHaveBeenCalled();
    expect(brokerPost).not.toHaveBeenCalled();
  });
});
