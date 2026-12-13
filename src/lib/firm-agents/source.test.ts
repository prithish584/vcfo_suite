import { describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';
import { consoleTargetOf, fallbackNote, mayFallBack, readGstAgentSource, subjectOf } from './source';

vi.mock('@/db/repositories/gst-returns', () => ({ systemFilingInstanceId: vi.fn() }));
vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: vi.fn() }));
vi.mock('./runs', () => ({ startFirmAgentRun: vi.fn() }));

const { tryConsoleAgent } = await import('./prefer');

/** GST_AGENTS_SOURCE: the console GST agents first, the built-in agents as fallback. No network, no db. */

const ctx = { userId: 'u-lead', role: 'intern' } as unknown as AuthContext;
const ENG = '11111111-1111-4111-8111-111111111111';

describe('the switch', () => {
  it('is builtin unless set to console', () => {
    expect(readGstAgentSource({})).toBe('builtin');
    expect(readGstAgentSource({ GST_AGENTS_SOURCE: 'builtin' })).toBe('builtin');
    expect(readGstAgentSource({ GST_AGENTS_SOURCE: 'nonsense' })).toBe('builtin');
    expect(readGstAgentSource({ GST_AGENTS_SOURCE: ' Console ' })).toBe('console');
  });

  it('maps the GST tasks to their console subjects, and nothing else', () => {
    expect(consoleTargetOf('gst-reg-01')).toEqual({ kind: 'registration', stepId: 'reg-4' });
    expect(consoleTargetOf('gstr-3b')).toEqual({ kind: 'obligation', obligationId: 'gst-gstr-3b' });
    expect(consoleTargetOf('spice-a')).toBeNull();
    expect(consoleTargetOf('toString')).toBeNull();
    expect(subjectOf({ kind: 'obligation', obligationId: 'gst-gstr-1' }, null)).toBeNull();
    expect(subjectOf({ kind: 'obligation', obligationId: 'gst-gstr-1' }, 'i1')).toEqual({ kind: 'obligation', obligationId: 'gst-gstr-1', instanceId: 'i1' });
  });

  it('falls back only when the console cannot take the work, never past the kill switch or access', () => {
    for (const e of ['not_configured', 'off', 'unauthorized', 'no_agent', 'no_environment', 'unreachable', 'no_agent_for_subject', 'no_filing']) expect(mayFallBack(e)).toBe(true);
    for (const e of ['agents_stopped', 'forbidden', 'not_found']) expect(mayFallBack(e)).toBe(false);
    expect(fallbackNote('not_configured')).toMatch(/API key is not set.*built-in agent ran/);
  });
});

describe('tryConsoleAgent', () => {
  const deps = (over: Partial<Parameters<typeof tryConsoleAgent>[2]> = {}) => ({
    source: () => 'console' as const,
    findFiling: vi.fn(async () => 'inst-1'),
    start: vi.fn(async () => ({ ok: true as const, value: { sessionId: 'sesn_1' } })),
    ...over,
  });

  it('changes nothing when the switch is off or the task has no console agent', async () => {
    const d = deps({ source: () => 'builtin' as const });
    expect(await tryConsoleAgent(ctx, { engagementId: ENG, taskId: 'gstr-3b', form: 'gstr3b', period: '112026' }, d)).toBeNull();
    expect(d.start).not.toHaveBeenCalled();
    expect(await tryConsoleAgent(ctx, { engagementId: ENG, taskId: 'spice-a', form: null, period: null }, deps())).toBeNull();
  });

  it('starts the console agent for a return on its filing', async () => {
    const d = deps();
    const out = await tryConsoleAgent(ctx, { engagementId: ENG, taskId: 'gstr-3b', form: 'gstr3b', period: '112026' }, d);
    expect(out).toEqual({ started: true, sessionId: 'sesn_1', code: 'G05', label: 'GSTR-3B and payment' });
    expect(d.findFiling).toHaveBeenCalledWith(ctx, ENG, 'gstr3b', '112026');
    expect(d.start).toHaveBeenCalledWith(ctx, ENG, { kind: 'obligation', obligationId: 'gst-gstr-3b', instanceId: 'inst-1' });
  });

  it('starts the registration agent with no filing lookup', async () => {
    const d = deps();
    const out = await tryConsoleAgent(ctx, { engagementId: ENG, taskId: 'gst-reg-01', form: null, period: null }, d);
    expect(out).toMatchObject({ started: true, code: 'G01' });
    expect(d.findFiling).not.toHaveBeenCalled();
  });

  it('falls back when the key is not set or the period has no filing', async () => {
    const noKey = deps({ start: vi.fn(async () => ({ ok: false as const, status: 503, error: 'not_configured', message: 'API key not set.' })) });
    expect(await tryConsoleAgent(ctx, { engagementId: ENG, taskId: 'gstr-1', form: 'gstr1', period: '112026' }, noKey)).toMatchObject({ started: false, fallBack: true });
    const noFiling = deps({ findFiling: vi.fn(async () => null) });
    expect(await tryConsoleAgent(ctx, { engagementId: ENG, taskId: 'gstr-1', form: 'gstr1', period: '112026' }, noFiling)).toMatchObject({ started: false, fallBack: true, note: expect.stringMatching(/no filing/) });
    expect(noFiling.start).not.toHaveBeenCalled();
  });

  it('does not fall back past the kill switch', async () => {
    const stopped = deps({ start: vi.fn(async () => ({ ok: false as const, status: 423, error: 'agents_stopped', message: 'Every agent is stopped by the kill switch in Settings > Agents.' })) });
    expect(await tryConsoleAgent(ctx, { engagementId: ENG, taskId: 'gstr-1', form: 'gstr1', period: '112026' }, stopped)).toEqual({
      started: false,
      fallBack: false,
      error: 'Every agent is stopped by the kill switch in Settings > Agents.',
    });
  });
});
