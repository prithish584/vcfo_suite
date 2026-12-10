import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * LB-01: the kill switch must end open live sessions in production, where the Inngest reaper
 * never runs. The callback refuses run operations while the switch is on; turning the switch on
 * stops every open session through the broker; and a cron route runs the reaper.
 */

vi.mock('@/auth/guards', () => ({ requireAnyRole: vi.fn(), requireAdmin: vi.fn() }));

const systemAgentSettings = vi.fn();
vi.mock('@/db/repositories/agent-settings', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@/db/repositories/agent-settings');
  return { ...actual, systemAgentSettings: (...a: unknown[]) => systemAgentSettings(...a) };
});

const repo = {
  systemGetLiveSession: vi.fn(),
  systemSessionOwnerContext: vi.fn(),
  systemApplySessionEventChange: vi.fn(),
  systemListOpenSessions: vi.fn(),
  systemEndSession: vi.fn(),
  systemSessionAuditActor: vi.fn(),
};
vi.mock('@/db/repositories/live-browser-sessions', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@/db/repositories/live-browser-sessions');
  const wrapped = Object.fromEntries(Object.entries(repo).map(([k, fn]) => [k, (...a: unknown[]) => fn(...a)]));
  return { ...actual, ...wrapped };
});

const brokerPost = vi.fn();
vi.mock('@/lib/live-browser/broker-client', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@/lib/live-browser/broker-client');
  return { ...actual, brokerPost: (...a: unknown[]) => brokerPost(...a) };
});
const auditLiveSessionChange = vi.fn();
vi.mock('@/lib/live-browser/audit', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@/lib/live-browser/audit');
  return { ...actual, auditLiveSessionChange: (...a: unknown[]) => auditLiveSessionChange(...a) };
});
const startAgentRunOp = vi.fn();
vi.mock('@/lib/assist-agents/run-ops', () => ({ startAgentRunOp: (...a: unknown[]) => startAgentRunOp(...a), updateAgentRunOp: vi.fn(), getAgentRunOp: vi.fn() }));
vi.mock('@/db/repositories/assist-agent-runs', () => ({ AssistAgentAccessError: class extends Error {}, addAgentRunAiUsage: vi.fn(), canSpendOnAgentRun: vi.fn() }));
vi.mock('@/lib/assist-agents/resolve', () => ({ AssistResolveRefused: class extends Error {}, resolveField: vi.fn() }));
vi.mock('@/db/demo-scope', () => ({ runInMain: (fn: () => unknown) => fn(), runInDemo: (fn: () => unknown) => fn(), demoEnabled: () => false }));

const { handleLiveBrowserCallback } = await import('./callback');
const { stopAllLiveSessions } = await import('./reap');
const { AGENT_SETTINGS_DEFAULTS } = await import('@/lib/card-agents/settings');
const { POST: cronReaper } = await import('../../../app/api/cron/live-browser/route');

const SID = '0a6c3a52-1f7e-4d55-9a07-1b2c3d4e5f60';
const SECRET = 'c'.repeat(64);
const row = { id: SID, status: 'running', taskId: 'spice-a', portalHost: '127.0.0.1', engagementId: 'eng-1', runId: null, startedBy: 'u-lead', createdAt: new Date(), lastActivityAt: new Date() };
const change = { before: row, after: { ...row, status: 'cancelled' } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('LIVE_BROWSER_SHARED_SECRET', 's'.repeat(48));
  vi.stubEnv('LIVE_BROWSER_URL', 'https://live.example.test');
  vi.stubEnv('LIVE_BROWSER_PUBLIC_URL', 'wss://live.example.test');
  systemAgentSettings.mockResolvedValue(AGENT_SETTINGS_DEFAULTS);
  repo.systemGetLiveSession.mockResolvedValue(row);
  repo.systemSessionOwnerContext.mockResolvedValue({ userId: 'u-lead', role: 'intern' });
  repo.systemListOpenSessions.mockResolvedValue([row, { ...row, id: 'b0a6c3a5-1f7e-4d55-9a07-1b2c3d4e5f60' }]);
  repo.systemEndSession.mockResolvedValue(change);
  repo.systemSessionAuditActor.mockResolvedValue({ userId: 'u-lead', role: 'intern' });
  brokerPost.mockResolvedValue({ status: 200, json: { ok: true } });
});

describe('callback while the kill switch is on (LB-01)', () => {
  const createRun = { op: 'createRun', sessionId: SID, demo: false, body: { subAgent: 'spice-a', portalHost: '127.0.0.1' } } as never;

  it('refuses run operations with 409 and never reaches the run', async () => {
    systemAgentSettings.mockResolvedValue({ ...AGENT_SETTINGS_DEFAULTS, killSwitch: true });
    const out = await handleLiveBrowserCallback(createRun);
    expect(out).toEqual({ status: 409, body: { ok: false, error: 'kill_switch' } });
    expect(startAgentRunOp).not.toHaveBeenCalled();
  });

  it('still records the session events, so the end reaches Suite', async () => {
    systemAgentSettings.mockResolvedValue({ ...AGENT_SETTINGS_DEFAULTS, killSwitch: true });
    repo.systemApplySessionEventChange.mockResolvedValue(null);
    const out = await handleLiveBrowserCallback({ op: 'event', sessionId: SID, demo: false, event: { status: 'cancelled' } } as never);
    expect(out.status).toBe(200);
  });
});

describe('stopAllLiveSessions (LB-01)', () => {
  it('asks the broker to stop every open session and marks each row ended', async () => {
    vi.stubEnv('LIVE_BROWSER_SHARED_SECRET', 's'.repeat(48));
    const stopped = await stopAllLiveSessions('kill_switch');
    expect(stopped).toBe(2);
    const stops = brokerPost.mock.calls.filter(([path]) => String(path).endsWith('/stop'));
    expect(stops).toHaveLength(2);
    expect(stops[0]![1]).toMatchObject({ sessionId: SID, reason: 'kill_switch' });
    expect(repo.systemEndSession).toHaveBeenCalledWith(SID, 'kill_switch', 'Stopped by the kill switch.');
    expect(auditLiveSessionChange).toHaveBeenCalledTimes(2);
  });

  it('still marks the rows ended when the broker does not answer', async () => {
    brokerPost.mockRejectedValue(new Error('down'));
    expect(await stopAllLiveSessions('kill_switch')).toBe(2);
    expect(repo.systemEndSession).toHaveBeenCalledTimes(2);
  });
});

describe('POST /api/cron/live-browser (LB-01)', () => {
  const req = (secret?: string) => new Request('https://app.test/api/cron/live-browser', { method: 'POST', headers: secret ? { 'x-cron-secret': secret } : {} });

  it('answers 404 without the cron secret and does nothing', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    expect((await cronReaper(req())).status).toBe(404);
    expect((await cronReaper(req('x'.repeat(64)))).status).toBe(404);
    expect(repo.systemListOpenSessions).not.toHaveBeenCalled();
  });

  it('runs the reaper with the secret and ends sessions while the kill switch is on', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    systemAgentSettings.mockResolvedValue({ ...AGENT_SETTINGS_DEFAULTS, killSwitch: true });
    const res = await cronReaper(req(SECRET));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, main: { checked: 2, ended: 2 } });
    expect(repo.systemEndSession).toHaveBeenCalledWith(SID, 'kill_switch', 'Stopped by the kill switch.');
  });
});
