// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AuthContext } from '@/auth/guards';
import type { StaffData } from '@/lib/ask/tools/staff';
import { linkServer } from './catalog';
import { buildLinkTools, PROPOSALS, type ActionPort, type LinkSources } from './link-tools';

/**
 * The Firm OS tools over fake data: no database, no network. Covers the client snapshot, the
 * registrations list, masking, the audit, and the proposal tools, which only ever prepare a card.
 */

const NOW = new Date('2026-12-12T10:00:00Z');
const ctx: AuthContext = { userId: 'p-1', email: 'lead@sbc.test', name: 'Asha', role: 'manager' };
const KESTREL = { dbId: '11111111-1111-4111-8111-111111111111', engagement: { id: 'kestrel', slug: 'kestrel', companyName: 'Kestrel Foods Private Limited', stage: 'Incorporation' }, state: {} };
const ROUTEWARE = { dbId: '22222222-2222-4222-8222-222222222222', engagement: { id: 'routeware', slug: 'routeware', companyName: 'Routeware Private Limited', stage: 'Incorporation' }, state: {} };
const ROUTE2 = { dbId: '33333333-3333-4333-8333-333333333333', engagement: { id: 'route-two', slug: 'route-two', companyName: 'Routeware Logistics LLP', stage: 'Incorporation' }, state: {} };
const filing = (particular: string, dueDate: string, filedOn: string | null) => ({
  id: particular + dueDate, engagementId: KESTREL.dbId, companyName: KESTREL.engagement.companyName, compliance: 'GST', particular, authority: 'GSTN', frequency: 'Monthly', dueDate, filedOn, periodLabel: 'Nov 2026', fyLabel: 'FY 2026-27',
});
const DATA = {
  engagements: [KESTREL, ROUTEWARE, ROUTE2],
  filings: [filing('GSTR-3B', '2026-12-01', null), filing('GSTR-1', '2026-12-20', null), filing('GSTR-3B', '2026-11-20', '2026-11-18')],
  now: NOW,
} as unknown as StaffData;

const REG = {
  kestrel: {
    'reg-gst': { stepId: 'reg-gst', rowKey: 'gst', number: '29ABCDE1234F1Z5', registeredOn: '2026-01-10', certificate: { name: 'gst.pdf', downloadable: true }, issuedOn: null, expiresOn: null, renewEveryMonths: null },
    'reg-pan': { stepId: 'reg-pan', rowKey: 'pan', number: 'ABCDE1234F', registeredOn: '2025-12-01', certificate: null, issuedOn: null, expiresOn: null, renewEveryMonths: null },
    'reg-fssai': { stepId: 'reg-fssai', rowKey: 'fssai', number: '11226999000123', registeredOn: '2025-01-01', certificate: null, issuedOn: '2025-01-01', expiresOn: '2027-01-05', renewEveryMonths: 24 },
  },
  routeware: {
    'reg-msme': { stepId: 'reg-msme', rowKey: 'msme', number: 'UDYAM-KR-03-0000001', registeredOn: '2026-03-01', certificate: null, issuedOn: null, expiresOn: '2028-03-01', renewEveryMonths: null },
  },
};

function sources(over: Partial<LinkSources> = {}): LinkSources {
  return {
    ctx,
    now: NOW,
    loadStaff: async () => DATA,
    reads: [
      { definition: { name: 'listTasks', description: 'Open tasks', input_schema: { type: 'object', properties: {} } }, run: async (input) => ({ count: 1, top: [{ title: 'Collect bank statement', company: input.company }] }) },
      { definition: { name: 'checkGstin', description: 'outside call', input_schema: { type: 'object', properties: {} } }, run: async () => 'never' },
    ],
    registrations: async (id) => (id ? { [id]: REG[id as keyof typeof REG] ?? {} } : REG) as never,
    stepTitle: (id) => ({ 'reg-gst': 'GST registration', 'reg-pan': 'PAN', 'reg-fssai': 'FSSAI licence', 'reg-msme': 'Udyam (MSME)' })[id] ?? id,
    changeStatus: async () => null,
    actions: null,
    ...over,
  };
}

const call = async (s: LinkSources, name: string, args: Record<string, unknown>) => {
  const audit = vi.fn();
  const server = linkServer(await buildLinkTools(s), audit);
  const out = await server.call(name, args);
  const json = out.isError ? null : JSON.parse(out.text);
  // A refusal the person should read comes back as a normal result {"error": "..."}.
  return { ...out, audit, json, refused: typeof json?.error === 'string' ? (json.error as string) : null };
};

describe('Firm OS link reads', () => {
  it('offers only the curated reads: no outside call such as checkGstin, and no propose_ tool when cards are off', async () => {
    const names = (await buildLinkTools(sources())).map((t) => t.name);
    expect(names).toContain('getClientSnapshot');
    expect(names).toContain('listRegistrations');
    expect(names).toContain('listTasks');
    expect(names).toContain('getChangeStatus');
    expect(names).not.toContain('checkGstin');
    expect(names.some((n) => n.startsWith('propose_'))).toBe(false);
    expect((await buildLinkTools(sources())).every((t) => t.readOnly)).toBe(true);
  });

  it('answers one client in one call: registrations, overdue and next filings, open tasks', async () => {
    const { json, audit } = await call(sources(), 'getClientSnapshot', { client: 'Kestrel' });
    expect(json.client).toMatchObject({ company: 'Kestrel Foods Private Limited', projectId: 'kestrel' });
    expect(json.summary.company).toBe('Kestrel Foods Private Limited');
    expect(json.registrations.map((r: { registration: string }) => r.registration)).toEqual(['GST registration', 'PAN', 'FSSAI licence']);
    expect(json.compliances.overdue).toEqual([expect.objectContaining({ filing: 'GSTR-3B', dueDate: '2026-12-01' })]);
    expect(json.compliances.dueNext).toEqual([expect.objectContaining({ filing: 'GSTR-1', dueDate: '2026-12-20' })]);
    expect(json.compliances.recentlyFiled).toHaveLength(1);
    expect(json.openTasks.top[0]).toMatchObject({ title: 'Collect bank statement', company: 'kestrel' });
    expect(audit).toHaveBeenCalledWith({ tool: 'getClientSnapshot', readOnly: true, argKeys: ['client'], result: 'ok' });
  });

  it('keeps the GSTIN readable and masks the PAN', async () => {
    const { text } = await call(sources(), 'getClientSnapshot', { client: 'kestrel' });
    expect(text).toContain('29ABCDE1234F1Z5');
    expect(text).not.toContain('"ABCDE1234F"');
    expect(text).toContain('XXXXXX234F');
  });

  it('asks which client when a name fits more than one, and says plainly when none is in scope', async () => {
    const many = await call(sources(), 'getClientSnapshot', { client: 'Route' });
    expect(many.refused).toMatch(/More than one client/);
    const none = await call(sources(), 'getClientSnapshot', { client: 'Zephyr' });
    expect(none.refused).toMatch(/No client matching/);
    expect(none.audit).toHaveBeenCalledWith(expect.objectContaining({ result: 'failed' }));
  });

  it('lists registrations across clients and narrows to the ones that expire soon', async () => {
    const all = await call(sources(), 'listRegistrations', {});
    expect(all.json.count).toBe(4);
    const soon = await call(sources(), 'listRegistrations', { expiringWithinDays: 60 });
    expect(soon.json.rows).toEqual([expect.objectContaining({ company: 'Kestrel Foods Private Limited', registration: 'FSSAI licence', expiresOn: '2027-01-05' })]);
  });

  it('hides a crash behind a plain line and never sends the error text', async () => {
    const s = sources({ loadStaff: async () => { throw new Error('connect ECONNREFUSED 10.0.0.5:5432'); } });
    const out = await call(s, 'listRegistrations', {});
    expect(out.isError).toBe(true);
    expect(out.text).not.toContain('10.0.0.5');
  });

  it('refuses a change id that is not an id', async () => {
    const out = await call(sources(), 'getChangeStatus', { changeId: "1' or 1=1" });
    expect(out.refused).toBe('That is not a change id.');
  });
});

describe('Firm OS link proposals', () => {
  const preview = vi.fn(async (_actx: unknown, input: { engagementId: string; value: string }) => ({
    title: `Add task: ${input.value}`,
    tier: 'T2' as const,
    engagementId: input.engagementId,
    rows: [{ action: 'tasks.create', target: {}, label: 'Task', oldValue: null, newValue: input.value, displayOld: '', displayNew: input.value, sensitive: false, source: null, checks: [] }],
  }));
  const execute = vi.fn();
  const task = { name: 'tasks.create', description: 'Adds a task to the Work board.', tier: 'T2', roles: ['admin', 'manager'], input: z.object({ engagementId: z.string(), value: z.string().min(3) }), preview, execute };
  const mail = { ...task, name: 'email.send', tier: 'T3' };

  function port(over: Partial<ActionPort> = {}): ActionPort & { createCard: ReturnType<typeof vi.fn> } {
    return {
      action: async (name) => (name === 'tasks.create' ? (task as never) : name === 'records.update' ? (mail as never) : null),
      clients: async () => [{ id: KESTREL.dbId, slug: 'kestrel', companyName: KESTREL.engagement.companyName }],
      killedTiers: new Set(),
      schemaOf: () => ({ type: 'object', properties: { engagementId: { type: 'string' }, value: { type: 'string' } } }),
      createCard: vi.fn(async () => '99999999-9999-4999-8999-999999999999'),
      ...over,
    } as never;
  }

  it('offers only T2 record changes the person may make', async () => {
    const names = (await buildLinkTools(sources({ actions: port() }))).filter((t) => !t.readOnly).map((t) => t.name);
    expect(names).toEqual(['propose_task']);
    expect(PROPOSALS.map(([, a]) => a)).not.toContain('email.send');
    const intern = await buildLinkTools(sources({ ctx: { ...ctx, role: 'intern' }, actions: port() }));
    expect(intern.some((t) => !t.readOnly)).toBe(false);
    const killed = await buildLinkTools(sources({ actions: port({ killedTiers: new Set(['T2']) }) }));
    expect(killed.some((t) => !t.readOnly)).toBe(false);
  });

  it('prepares a card on the person\'s own client and never runs the action', async () => {
    const p = port();
    const out = await call(sources({ actions: p }), 'propose_task', { engagementId: 'Kestrel Foods', value: 'Chase the GST login' });
    expect(out.isError).toBe(false);
    expect(out.json).toMatchObject({ prepared: true, changeId: '99999999-9999-4999-8999-999999999999' });
    expect(out.json.message).toMatch(/Asha's VCFO Suite Approvals inbox\. Nothing changes until they accept/);
    expect(execute).not.toHaveBeenCalled();
    const card = p.createCard.mock.calls[0]![0] as { draft: { rows: Array<{ target: { engagementId: string } }> }; expiresAt: Date };
    expect(card.draft.rows[0]!.target.engagementId).toBe(KESTREL.dbId);
    expect(card.expiresAt.getTime() - NOW.getTime()).toBe(72 * 3_600_000);
    expect(out.audit).toHaveBeenCalledWith({ tool: 'propose_task', readOnly: false, argKeys: ['engagementId', 'value'], result: 'ok' });
  });

  it('refuses a client outside the person\'s own clients, and bad input, without a card', async () => {
    const p = port();
    const other = await call(sources({ actions: p }), 'propose_task', { engagementId: 'Routeware', value: 'Planted task' });
    expect(other.refused).toMatch(/not among this person's own clients/);
    const bad = await call(sources({ actions: p }), 'propose_task', { engagementId: 'kestrel', value: 'x' });
    expect(bad.refused).toMatch(/not valid/);
    expect(p.createCard).not.toHaveBeenCalled();
  });

  it('checks the kill switch again at call time', async () => {
    const killed = new Set<string>();
    const p = port({ killedTiers: killed });
    const server = linkServer(await buildLinkTools(sources({ actions: p })), vi.fn());
    killed.add('T2');
    const out = await server.call('propose_task', { engagementId: 'kestrel', value: 'Chase the GST login' });
    expect(JSON.parse(out.text).error).toMatch(/switched off/);
    expect(p.createCard).not.toHaveBeenCalled();
  });
});
