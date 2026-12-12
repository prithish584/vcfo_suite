import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The start checks added by the security review (docs/security/portal-agents-review-2026-12.md):
 *   LB-05  "Fill now" carries `{ key, valueSha256 }` for each field, and the list is required.
 *   LB-09  only a task at level `ready` or `practice` starts a live session.
 *   LB-10  one session per portal login compares a normalised label.
 */

vi.mock('@/auth/guards', () => ({ requireAnyRole: vi.fn() }));

const settings = { killSwitch: false, onePerLogin: true, browserHoursCap: 100, idleMinutes: 15, maxMinutes: 90, tasksOff: [] as string[] };
vi.mock('@/db/repositories/agent-settings', () => ({ getAgentSettings: vi.fn(async () => settings) }));
vi.mock('@/lib/card-agents/config', () => ({ browserConfigured: () => true }));
vi.mock('@/lib/card-agents/settings', () => ({ routeOpenFor: () => true }));

const repo = {
  createLiveSession: vi.fn(),
  systemApplySessionEvent: vi.fn(),
  systemBrowserMinutesThisMonth: vi.fn(async () => 0),
  systemEndSession: vi.fn(),
  systemOpenSessionForLogin: vi.fn(async () => null),
  toLiveSessionView: vi.fn((row: { id: string }) => ({ id: row.id })),
};
vi.mock('@/db/repositories/live-browser-sessions', () => repo);
const assistProfileFor = vi.fn();
vi.mock('@/lib/api/assist-profile', () => ({ assistProfileFor: (...a: unknown[]) => assistProfileFor(...a) }));
vi.mock('@/lib/assist-agents/catalog-body', () => ({ assistCatalogBody: vi.fn(async () => ({ ok: true })) }));
vi.mock('@/lib/assist-agents/signing', () => ({ signRecipe: (recipe: unknown) => ({ recipe, sig: 'sig', alg: 'Ed25519', keyId: 'k' }) }));
vi.mock('./audit', () => ({ auditLiveSession: vi.fn(), auditLiveSessionChange: vi.fn() }));
const brokerPost = vi.fn();
vi.mock('./broker-client', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('./broker-client');
  return { ...actual, brokerPost: (...a: unknown[]) => brokerPost(...a) };
});
const catalog = await vi.importActual<typeof import('@/lib/assist-agents/catalog')>('@/lib/assist-agents/catalog');
const findSubAgent = vi.fn(catalog.findSubAgent);
vi.mock('@/lib/assist-agents/catalog', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@/lib/assist-agents/catalog');
  return { ...actual, findSubAgent: (id: string) => findSubAgent(id) };
});

const { startLiveSession, startLiveSessionSchema, liveApprovalFor } = await import('./start');
const { loginLabelKey } = await import('./login-label');
const { approvedFieldsFor } = await import('./approval-table');
const { getRecipe } = await import('@/lib/assist-agents/registry');

const lead = { userId: 'u-lead', email: 'lead@vcfo.local', name: 'Lead', role: 'intern' } as never;
const PROFILE = { company: { proposedNames: ['Orbit Labs Private Limited'], type: 'New Company (Others)', class: 'Private', nicCode: '62011' } };
const SHA = 'a'.repeat(64);
const base = { engagementId: 'eng-1', taskId: 'spice-a', portalLoginLabel: 'Kestrel-MCA', approved: [{ key: 'company.class', valueSha256: SHA }] };

beforeEach(() => {
  vi.clearAllMocks();
  findSubAgent.mockImplementation(catalog.findSubAgent);
  assistProfileFor.mockResolvedValue({ ok: true, result: { schemaVersion: 1, companyName: 'Orbit Labs', profile: PROFILE, missing: [], notes: [] } });
  repo.createLiveSession.mockResolvedValue({ row: { id: 'sess-1', engagementId: 'eng-1' }, companyName: 'Orbit Labs' });
  repo.systemApplySessionEvent.mockResolvedValue(null);
  brokerPost.mockResolvedValue({ status: 201, json: { ok: true, node: 'n1' } });
});

describe('approval at start (LB-05)', () => {
  it('requires the approval list, each entry a key and a SHA-256', () => {
    const { approved: _a, ...noApproval } = base;
    expect(startLiveSessionSchema.safeParse(noApproval).success).toBe(false);
    expect(startLiveSessionSchema.safeParse({ ...base, approvedKeys: ['company.class'] }).success).toBe(false);
    expect(startLiveSessionSchema.safeParse({ ...base, approved: [{ key: 'company.class', valueSha256: 'nothex' }] }).success).toBe(false);
    expect(startLiveSessionSchema.safeParse({ ...base, approved: [{ key: '__proto__.x', valueSha256: SHA }] }).success).toBe(false);
    expect(startLiveSessionSchema.safeParse({ ...base, approved: [] }).success).toBe(true);
    expect(startLiveSessionSchema.safeParse(base).success).toBe(true);
  });

  it('sends the approval list to the broker unchanged', async () => {
    const out = await startLiveSession(lead, base);
    expect(out.status).toBe(201);
    expect(brokerPost).toHaveBeenCalledWith('/sessions', expect.objectContaining({ approved: base.approved }));
    expect(brokerPost.mock.calls[0]![1]).not.toHaveProperty('approvedKeys');
  });

  it('gives "Before I fill" the table the broker will compare against', async () => {
    const out = await liveApprovalFor(lead, 'eng-1', 'spice-a');
    // The values and their hashes come back in one answer, so "Before I fill" cannot show one and approve another.
    expect(out).toEqual({
      ok: true,
      approved: approvedFieldsFor(getRecipe('spice-a'), PROFILE),
      result: { schemaVersion: 1, companyName: 'Orbit Labs', profile: PROFILE, missing: [], notes: [] },
    });
    expect(out.ok && out.approved.find((a) => a.key === 'company.class')?.valueSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await liveApprovalFor(lead, 'eng-1', 'no-such-task')).toEqual({ ok: false, status: 400, error: 'no_recipe' });
    assistProfileFor.mockResolvedValueOnce({ ok: false, status: 404, error: 'not_found' });
    expect(await liveApprovalFor(lead, 'eng-x', 'spice-a')).toEqual({ ok: false, status: 404, error: 'not_found' });
  });
});

describe('level at start (LB-09)', () => {
  it('refuses a task still "coming", even with a recipe', async () => {
    const task = catalog.findSubAgent('spice-a')!;
    findSubAgent.mockImplementation((id: string) => (id === 'coming-task' ? { ...task, id: 'coming-task', status: 'later', portal: 'other' as never } : catalog.findSubAgent(id)));
    const out = await startLiveSession(lead, { ...base, taskId: 'coming-task' });
    expect(out).toEqual({ status: 403, body: { ok: false, error: 'not_ready' } });
    expect(repo.createLiveSession).not.toHaveBeenCalled();
    expect(brokerPost).not.toHaveBeenCalled();
  });

  it('starts a practice task on the mock portal', async () => {
    expect((await startLiveSession(lead, base)).status).toBe(201);
  });
});

describe('one session per portal login (LB-10)', () => {
  it('folds case, width and whitespace only', () => {
    const key = loginLabelKey('kestrel-mca');
    for (const same of ['Kestrel-MCA', ' KESTREL-mca ', 'kestrel -mca', 'ｋｅｓｔｒｅｌ－ｍｃａ', 'kestrel​-mca']) expect(loginLabelKey(same)).toBe(key);
    expect(loginLabelKey('kestrel-mca2')).not.toBe(key);
    expect(loginLabelKey('Lead@Firm.Test')).toBe('lead@firm.test');
  });

  it('keeps dots, dashes and underscores, so different logins never collide', () => {
    expect(loginLabelKey('a.b@x.com')).not.toBe(loginLabelKey('ab@x.com'));
    expect(loginLabelKey('kestrel-mca')).not.toBe(loginLabelKey('kestrel_mca'));
    expect(loginLabelKey('kestrel-mca')).not.toBe(loginLabelKey('kestrelmca'));
    expect(loginLabelKey('राम')).toBe('राम');
    expect(loginLabelKey('---')).toBe('---');
    expect(loginLabelKey('राम')).not.toBe(loginLabelKey('श्याम'));
  });

  it('checks the open sessions with the label as typed and saves it trimmed', async () => {
    await startLiveSession(lead, { ...base, portalLoginLabel: '  Kestrel-MCA  ' });
    expect(repo.systemOpenSessionForLogin).toHaveBeenCalledWith('Kestrel-MCA');
    expect(repo.createLiveSession).toHaveBeenCalledWith(lead, 'eng-1', expect.objectContaining({ portalLoginLabel: 'Kestrel-MCA' }));
  });
});
