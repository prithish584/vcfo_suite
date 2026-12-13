import { describe, expect, it } from 'vitest';
import { answerBlockSchema, type AnswerBlock } from '@/data/ask/blocks';
import { blocksFromToolResult, TOOL_TEMPLATES, wideToolResult } from './from-tools';
import { hydrateBlocks } from './hydrate';
import { ROW_TOOLS } from './rows';

/** One fixture per mapped tool, shaped like the tool's real result (`src/lib/ask/tools`). */
const FIXTURES: Record<string, { input: Record<string, unknown>; result: unknown; shell?: 'client' }> = {
  listWaitingOnClient: {
    input: {},
    result: { count: 9, top: [{ engagementId: 'acme', company: 'Acme India', stepId: 'pre-14', stepTitle: 'Registered Office Address', daysWaiting: 2 }] },
  },
  listOverdueAndDueSoon: {
    input: { days: 7 },
    result: {
      count: 2,
      top: [
        { engagementId: 'acme', company: 'Acme India', item: 'GSTR-3B', dueDate: '2026-10-20', overdue: true },
        { engagementId: 'kestrel', company: 'Kestrel Foods', item: 'TDS return', dueDate: '2026-11-30', overdue: false },
      ],
    },
  },
  listPendingApprovals: {
    input: {},
    result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India', stepId: 'pre-9', stepTitle: 'Director Details', kind: 'client_submit', daysWaiting: 1 }] },
  },
  listApprovalsInbox: {
    input: {},
    result: { count: 1, byKind: { changeset: 1 }, top: [{ id: 'changeset:c1', kind: 'changeset', title: 'Start GSTR-3B Agent', client: 'Kestrel Foods', since: '2026-11-29T10:00:00.000Z', due: null, href: '/app/lead/ask', actor: { label: 'You', you: true } }] },
  },
  listAgentRuns: {
    input: {},
    result: {
      count: 1,
      open: 1,
      top: [
        {
          id: 'gst:00000000-0000-4000-8000-000000000001',
          kind: 'gst',
          table: 'gst_return_runs',
          rowId: '00000000-0000-4000-8000-000000000001',
          route: 'api',
          status: 'waiting_person',
          rawStatus: 'consent_needed',
          label: 'Your turn: consent OTP',
          taskId: 'gstr-3b',
          agentName: 'GSTR-3B Agent',
          engagementId: 'kestrel',
          companyName: 'Kestrel Foods',
          gate: 'OTP',
          progress: { done: 0, total: 0, text: 'Oct 2026' },
          startedAt: '2026-11-29T10:00:00.000Z',
          endedAt: null,
          startedBy: 'Asha',
          result: null,
          error: null,
          href: '/app/lead/assist-runs',
          controls: ['status', 'cancel'],
        },
      ],
    },
  },
  getProjectSummary: {
    input: { project: 'Acme' },
    result: { engagementId: 'acme', company: 'Acme India', stage: 'Incorporation', health: 'on-track', currentStep: { stepId: 'pre-14', title: 'Registered Office Address', phase: 'SPICe+ Part B' }, blocker: 'On track', completedSteps: 6, totalSteps: 40, overdueFilings: 0 },
  },
  getPhaseProgress: {
    input: { engagementId: 'acme' },
    result: {
      engagementId: 'acme',
      company: 'Acme India',
      phases: [
        { id: 'pre-inc-phase-1', name: 'SPICe+ Part A', done: 5, total: 5, state: 'done' },
        { id: 'pre-inc-phase-2', name: 'SPICe+ Part B', done: 1, total: 12, state: 'current', currentStep: { id: 'pre-14', title: 'Registered Office Address', owner: 'client', locked: false } },
        { id: 'post-inc-phase-3', name: 'Post-incorporation', done: 0, total: 9, state: 'upcoming' },
      ],
    },
  },
  getFirmPulse: { input: {}, result: { activeProjects: 12, waitingOnClients: 4, pendingApprovals: 2, overdueFilings: 0 } },
  listMySteps: { input: {}, result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India', stepId: 'pre-3', stepTitle: 'Name Reservation', status: 'overdue' }] } },
  listStuck: { input: {}, result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India', reason: 'Blocked', overdueSteps: ['Name Reservation'], clientPendingSteps: [] }] } },
  listTasks: { input: { mine: true }, result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India', title: 'Call the landlord', status: 'in-progress', dueAt: '2026-12-02T10:00:00.000Z', assignedToCaller: true }] } },
  listDocumentRequests: {
    input: {},
    result: {
      count: 2,
      top: [
        { engagementId: 'acme', company: 'Acme India', label: 'Lease deed', status: 'pending', dueAt: '2026-12-05' },
        { engagementId: 'acme', company: 'Acme India', label: 'Utility bill', status: 'uploaded', dueAt: null },
      ],
    },
  },
  listBoardMeetings: { input: {}, result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India', meeting: 'Board 2', date: '2026-12-15', status: 'Notice sent', stage: 'notice' }] } },
  listLabourRegisters: { input: {}, result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India', state: 'KA', periodFrom: '2026-10-01', periodTo: '2026-10-31', stage: 'mapping' }] } },
  listBudgets: { input: {}, result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India', title: 'Operating budget', financialYear: 'FY 2026-27', status: 'draft', sections: '3 of 8', grandTotal: '1250000.00' }] } },
  listVaultDocuments: {
    input: { company: 'acme' },
    result: { engagementId: 'acme', company: 'Acme India', count: 1, files: [{ fileName: 'Lease deed.pdf', category: 'address-proof', step: 'Registered Office Address', sharedWithClient: true, review: 'approved', added: '2026-10-01' }] },
  },
  getMyDay: {
    input: {},
    result: {
      count: 2,
      counts: { overdue: 1 },
      top: [
        { rank: 1, kind: 'Overdue', title: 'GSTR-3B', detail: 'GST · 3 days late', company: 'Acme India', engagementId: 'acme', dueOn: '2026-11-26' },
        { rank: 2, kind: 'Task', title: 'Call the landlord', detail: null, company: 'Acme India', engagementId: 'acme', dueOn: null },
      ],
    },
  },
  getUpcomingCompliances: {
    shell: 'client',
    input: { days: 30 },
    result: [
      { name: 'GSTR-3B', dueDate: '2026-10-20', status: 'overdue' },
      { name: 'TDS return', dueDate: '2026-12-07', status: 'due-soon' },
    ],
  },
  // ---- The connector read tools (src/lib/ask/tools/connectors/), staff only ----
  listZohoInvoices: {
    input: { company: 'Acme' },
    result: {
      source: 'Zoho Books',
      organisation: 'SBC Books',
      company: 'Acme India',
      count: 1,
      totals: { invoiced: '₹10,000', outstanding: '₹10,000', invoicedValue: 10000, outstandingValue: 10000 },
      ageing: { buckets: [{ label: '0–30 days', amount: '₹10,000', value: 10000, count: 1 }], total: { amount: '₹10,000', value: 10000, count: 1 } },
      top: [{ invoiceNumber: 'INV-1', customer: 'Acme India', date: '2026-10-10', status: 'overdue', total: '₹10,000', balance: '₹10,000' }],
    },
  },
  getTallyLedgers: {
    input: {},
    result: { syncedAt: '2026-11-28T12:00:00.000Z', count: 1, totals: { sales: '₹3,500', receipts: '₹2,500' }, salesByMonth: [], top: [{ party: 'Acme India', sales: '₹3,500', receipts: '₹2,500', vouchers: 3 }] },
  },
  listZohoContacts: { input: {}, result: { organisation: 'SBC Books', count: 1, top: [{ name: 'Beta LLP', status: 'active', gstTreatment: 'business_gst', gstin: 'XXXXXXXXXXXF1Z5' }] } },

  listTallyVouchers: {
    input: {},
    result: { syncedAt: '2026-11-28T12:00:00.000Z', count: 1, top: [{ date: '2026-10-20', voucherNo: 'R-9', party: 'Acme', kind: 'receipt', amount: '₹2,500', approval: 'pending' }] },
  },
  getTallyOutstanding: {
    input: {},
    result: {
      syncedAt: '2026-11-28T12:00:00.000Z',
      count: 1,
      totals: { outstanding: '₹1,000', overdue: '₹1,000' },
      ageing: [{ label: 'Not yet due', amount: '₹0', value: 0, invoices: 0 }, { label: '1 to 30 days overdue', amount: '₹1,000', value: 1000, invoices: 1 }],
      parties: [{ party: 'Acme India', outstanding: '₹1,000', overdue: '₹1,000', outstandingValue: 1000, overdueValue: 1000, oldestDaysOverdue: 25 }],
    },
  },
  listReceivablesOutstanding: {
    input: {},
    result: {
      asOf: '2026-11-29',
      count: 1,
      top: [{ client: 'Acme', sheet: 'Summit', openCount: 1, openInr: 300, open: '₹300', overdueInr: 0, overdue: '₹0', oldestDaysOverdue: 0, disputedCount: 0, buckets: [] }],
      totals: { openCount: 1, openInr: 300, open: '₹300', overdueInr: 0, overdue: '₹0', buckets: [{ bucket: 'not_due', label: 'Not yet due', count: 1, inr: 300, amount: '₹300' }] },
    },
  },
  listRecentReceipts: {
    input: {},
    result: { from: '2026-10-30', to: '2026-11-29', count: 1, total: '₹1,200', top: [{ id: 'i1', client: 'Acme', invoiceNo: 'SC/1', paidOn: '2026-11-25', paid: '₹1,200', paidVia: 'neft' }] },
  },
  listOverdueInvoices: {
    input: {},
    result: { count: 1, total: '₹1,000', top: [{ id: 'inv-1', client: 'Acme', invoiceNo: 'SC/1', dueDate: '2026-09-01', daysOverdue: 89, amount: '₹1,000', remindersPaused: false }] },
  },
  listReceivablesFollowUps: { input: {}, result: { count: 1, top: [{ id: 'e1', subject: 'Invoice SC/1', kind: 'new_invoice', recipient: 'ap@acme.test', status: 'sent', at: '2026-11-20T10:00:00.000Z' }] } },
  getBoardMeeting: { input: { company: 'Acme' }, result: { meeting: 'Board 2', company: 'Acme', progress: [{ step: 'Notice drafted', state: 'done' }, { step: 'Notice sent', state: 'now' }] } },
  listBoardMinutesDue: {
    input: {},
    result: { count: 1, top: [{ id: 'm1', engagementId: 'acme', company: 'Acme', meeting: 'Board 1', date: '2026-10-01', momDue: '2026-10-31', minutes: 'Not uploaded', overdue: true, href: '/app/lead/compliances/obligations/meetings/m1' }] },
  },
  listBoardResolutionsPending: { input: {}, result: { count: 1, top: [{ id: 'r1', title: 'Open bank account', status: 'Draft', signed: '0 of 2' }] } },
  searchMyMail: { input: { query: 'AOC-4' }, result: { count: 1, top: [{ id: 'msg-1', subject: 'AOC-4 for Acme', from: 'Ravi <ravi@client.test>', date: '2026-11-20' }] } },
  listMyCalendar: { input: {}, result: { count: 1, top: [{ id: 'ev1', subject: 'Board meeting', date: '2026-12-01', start: '11:00', end: '12:00' }] } },
  searchClientFolder: { input: { company: 'Acme' }, result: { company: 'Acme India', count: 1, files: [{ name: 'Lease deed.pdf' }] } },
  getGstReturnStatus: {
    input: { company: 'Kestrel' },
    result: { company: 'Kestrel Foods', returns: [{ form: 'GSTR-3B', period: 'Oct 2026', status: 'filed', arn: 'AA2910260012345', filedOn: '2026-11-19' }] },
  },
  listGstNotices: {
    input: { company: 'Kestrel' },
    result: { count: 1, top: [{ engagementId: 'kestrel', company: 'Kestrel Foods', noticeType: 'ASMT-10', refId: 'R1', dueOn: '2026-11-20', state: 'open' }] },
  },
};

/** The connector tools, which draw nothing in the client shell. */
const CONNECTOR_FIXTURES = Object.keys(FIXTURES).slice(Object.keys(FIXTURES).indexOf('listZohoInvoices'));

const blockOf = (tool: string): AnswerBlock => {
  const f = FIXTURES[tool]!;
  const blocks = blocksFromToolResult(tool, f.input, f.result, f.shell ?? 'admin', f.shell ? undefined : '/app/manager');
  expect(blocks, tool).toHaveLength(1);
  return blocks![0]!;
};

describe('blocksFromToolResult', () => {
  it('has a fixture for every mapped tool, and a template for every tool with rows', () => {
    expect(Object.keys(FIXTURES).sort()).toEqual(Object.keys(TOOL_TEMPLATES).sort());
    for (const tool of ROW_TOOLS) expect(TOOL_TEMPLATES[tool], tool).toBeDefined();
  });

  it.each(Object.keys(TOOL_TEMPLATES))('%s becomes its template, with no model', (tool) => {
    const block = blockOf(tool);
    expect(block.type).toBe(TOOL_TEMPLATES[tool]);
    expect(answerBlockSchema.safeParse(block).success).toBe(true);
    for (const href of JSON.stringify(block).match(/"href":"[^"]*"/g) ?? []) expect(href).toMatch(/^"href":"\/app\//);
  });

  it('draws an agent run from its own view, with its controls and the name in full', () => {
    expect(blockOf('listAgentRuns')).toEqual({
      type: 'agentRun',
      agent: 'GSTR-3B Agent',
      company: 'Kestrel Foods',
      status: 'Your turn: consent OTP',
      tone: 'warn',
      waitingFor: 'the OTP, typed by a person',
      steps: [],
      href: '/app/lead/assist-runs',
      runId: 'gst:00000000-0000-4000-8000-000000000001',
      controls: ['cancel'],
    });
    expect(blockOf('listApprovalsInbox')).toMatchObject({ type: 'approvals', items: [{ id: 'changeset:c1', title: 'Start GSTR-3B Agent', sub: 'Kestrel Foods' }] });
    expect(blocksFromToolResult('listAgentRuns', {}, FIXTURES.listAgentRuns!.result, 'client')).toBeNull();
  });

  it('maps each row faithfully', () => {
    expect(blockOf('listWaitingOnClient')).toMatchObject({ title: 'Waiting on the client', total: 9, items: [{ id: 'acme:pre-14', title: 'Acme India', sub: 'Registered Office Address', status: 'Waiting 2 days', tone: 'warn' }] });
    expect(blockOf('listOverdueAndDueSoon')).toMatchObject({
      items: [
        { label: 'GSTR-3B', date: '20 Oct 2026', tone: 'bad', sub: 'Acme India · Overdue', href: '/app/manager/projects/acme' },
        { label: 'TDS return', date: '30 Nov 2026', tone: 'warn' },
      ],
    });
    expect(blockOf('listPendingApprovals')).toMatchObject({ items: [{ id: 'acme:pre-9', kind: 'Client submit', title: 'Director Details', sub: 'Acme India · waiting 1 day' }] });
    expect(blockOf('getProjectSummary')).toMatchObject({ company: 'Acme India', status: 'On track', tone: 'ok', next: 'Registered Office Address', open: [], facts: [{ label: 'Stage', value: 'Incorporation' }, { label: 'Phase', value: 'SPICe+ Part B' }, { label: 'Steps done', value: '6 of 40' }, { label: 'Overdue filings', value: '0' }] });
    expect(blockOf('getPhaseProgress')).toMatchObject({
      title: 'Phases: Acme India',
      items: [
        { label: 'SPICe+ Part A', state: 'done', note: '5 of 5 steps' },
        { label: 'SPICe+ Part B', state: 'now', note: '1 of 12 steps · now: Registered Office Address' },
        { label: 'Post-incorporation', state: 'next' },
      ],
    });
    expect(blockOf('listDocumentRequests')).toMatchObject({ items: [{ label: 'Lease deed', state: 'missing', note: 'Acme India · due 5 Dec 2026' }, { label: 'Utility bill', state: 'now' }] });
    expect(blockOf('listTasks')).toMatchObject({ items: [{ title: 'Call the landlord', sub: 'Acme India', status: 'In progress', tone: 'prog', due: '2 Dec 2026' }] });
    expect(blockOf('listStuck')).toMatchObject({ items: [{ title: 'Acme India', sub: 'Name Reservation', status: 'Blocked', tone: 'bad' }] });
    expect(blockOf('getMyDay')).toMatchObject({ items: [{ title: 'GSTR-3B', sub: 'Acme India · GST · 3 days late', status: 'Overdue', tone: 'bad', due: '26 Nov 2026' }, { title: 'Call the landlord', status: 'Task' }] });
    expect(blockOf('listBudgets')).toMatchObject({ columns: ['Client', 'Budget', 'Year', 'Status', 'Sections', 'Total'], rows: [['Acme India', 'Operating budget', 'FY 2026-27', 'Draft', '3 of 8', '₹12,50,000']], numeric: [5] });
    expect(blockOf('listVaultDocuments')).toMatchObject({ items: [{ name: 'Lease deed.pdf', kind: 'Address proof' }] });
    expect(blockOf('getUpcomingCompliances')).toMatchObject({ items: [{ label: 'GSTR-3B', date: '20 Oct 2026', tone: 'bad', sub: 'Overdue' }, { label: 'TDS return', tone: 'warn' }] });
  });

  it('names the open steps and the overdue filings of a project, and gives the overdue filings a card of their own', () => {
    const overdueList = Array.from({ length: 10 }, (_, i) => ({ form: i % 2 ? 'GSTR-3B' : 'TDS payment', period: `${['Jun', 'Jul', 'Aug', 'Sep', 'Oct'][i % 5]} 2026`, dueDate: `2026-${String(7 + (i % 5)).padStart(2, '0')}-20` }));
    const result = {
      ...(FIXTURES.getProjectSummary!.result as object),
      company: 'WebPT India',
      completedSteps: 36,
      totalSteps: 40,
      openSteps: ['Past filings', 'Evidence', 'Shops and establishment', 'Mark live'],
      overdueFilings: 14,
      overdueList,
    };
    const blocks = blocksFromToolResult('getProjectSummary', {}, result, 'admin', '/app/manager');
    expect(blocks).toHaveLength(2);
    const brief = blocks![0] as { open: string[] };
    expect(brief.open[0]).toBe('4 steps open: Past filings, Evidence, Shops and establishment, Mark live');
    expect(brief.open[1]).toBe('Overdue: TDS payment for Jun 2026, due 20 Jul 2026');
    expect(brief.open.at(-1)).toBe('and 10 more overdue filings');
    expect(brief.open.length).toBeLessThanOrEqual(6);
    expect(blocks![1]).toMatchObject({ type: 'deadlines', title: 'Overdue filings (10 of 14)' });
    expect((blocks![1] as { items: unknown[] }).items).toHaveLength(10);
    expect((blocks![1] as { items: Array<{ label: string; sub: string; date: string }> }).items[0]).toMatchObject({ label: 'TDS payment', date: '20 Jul 2026', sub: 'Jun 2026 · Overdue' });
  });

  it('returns null for an unmapped tool, an error, an empty list or a shape it does not know', () => {
    expect(blocksFromToolResult('getStepExplainerContext', {}, { stepId: 'pre-1' }, 'client')).toBeNull();
    expect(blocksFromToolResult('listTasks', {}, { error: 'not_available' }, 'admin')).toBeNull();
    expect(blocksFromToolResult('getProjectSummary', {}, { error: 'no_match' }, 'admin')).toBeNull();
    expect(blocksFromToolResult('listWaitingOnClient', {}, { count: 0, top: [] }, 'admin')).toBeNull();
    expect(blocksFromToolResult('listBudgets', {}, 'nonsense', 'admin')).toBeNull();
    expect(blocksFromToolResult('listStuck', {}, null, 'admin')).toBeNull();
  });

  it('never gives a client a staff-only card or a project link', () => {
    expect(blocksFromToolResult('listWaitingOnClient', {}, FIXTURES.listWaitingOnClient!.result, 'client')).toBeNull();
    expect(blocksFromToolResult('getProjectSummary', {}, FIXTURES.getProjectSummary!.result, 'client')).toBeNull();
    const phases = blocksFromToolResult('getPhaseProgress', {}, (FIXTURES.getPhaseProgress!.result as { phases: unknown[] }).phases, 'client', '/app/admin');
    expect(phases?.[0]).toMatchObject({ type: 'checklist', title: 'Phase progress' });
    expect(JSON.stringify(phases)).not.toContain('href');
  });

  it('leaves the link out when it does not know where the person works', () => {
    const blocks = blocksFromToolResult('listStuck', {}, FIXTURES.listStuck!.result, 'admin');
    expect(JSON.stringify(blocks)).not.toContain('href');
  });

  it('sends a lead to the lead pages', () => {
    const blocks = blocksFromToolResult('listStuck', {}, FIXTURES.listStuck!.result, 'admin', '/app/lead');
    expect(blocks?.[0]).toMatchObject({ items: [{ href: '/app/lead/engagements/acme' }] });
  });

  it.each(CONNECTOR_FIXTURES)('%s draws nothing in the client shell', (tool) => {
    const f = FIXTURES[tool]!;
    expect(blocksFromToolResult(tool, f.input, f.result, 'client')).toBeNull();
  });

  it('draws the connector cards with the contents the tools returned', () => {
    expect(blockOf('listReceivablesOutstanding')).toMatchObject({ type: 'ledger' });
    expect(blockOf('listZohoInvoices')).toMatchObject({ type: 'ledger' });
    expect(blockOf('searchMyMail')).toMatchObject({ type: 'records', items: [{ title: 'AOC-4 for Acme', due: '20 Nov 2026' }] });
    expect(blockOf('listGstNotices')).toMatchObject({ type: 'records', title: 'GST notices', items: [{ title: 'ASMT-10', status: 'Open', tone: 'bad', href: '/app/manager/projects/kestrel' }] });
    expect(blockOf('searchClientFolder')).toMatchObject({ type: 'sources', items: [{ name: 'Lease deed.pdf', kind: 'SharePoint PDF' }] });
  });

  it('lets a model block name connector rows, and a ledger name its tool', () => {
    const toolResults = ['listGstNotices', 'searchMyMail', 'listOverdueInvoices', 'listReceivablesOutstanding'].map((name) => ({ name, input: FIXTURES[name]!.input, result: FIXTURES[name]!.result }));
    const blocks = hydrateBlocks(
      [
        { t: 'records', i: ['listGstNotices#1', 'msg-1', 'inv-1'] },
        { t: 'ledger', i: ['listReceivablesOutstanding'] },
      ],
      { shell: 'admin', toolResults, linkBase: '/app/manager' as never },
    );
    expect(blocks[0]).toMatchObject({ type: 'records', items: [{ title: 'ASMT-10' }, { title: 'AOC-4 for Acme' }, { title: 'Acme · SC/1' }] });
    expect(blocks[1]).toMatchObject({ type: 'ledger' });
  });
});

describe('wideToolResult', () => {
  it('reads the three firm lists up to a card of rows, and nothing else', () => {
    const filings = Array.from({ length: 15 }, (_, i) => ({ engagementId: `e${i}`, companyName: `Company ${i}`, particular: 'GSTR-3B', dueDate: `2026-01-${String(i + 1).padStart(2, '0')}`, filedOn: null }));
    const data = { engagements: [], filings, now: new Date('2026-02-01T00:00:00Z') } as never;
    const wide = wideToolResult('listOverdueAndDueSoon', data, { days: 7 });
    expect(wide?.count).toBe(15);
    expect(wide?.top).toHaveLength(12);
    expect(wideToolResult('listWaitingOnClient', data, {})).toEqual({ count: 0, top: [] });
    expect(wideToolResult('listTasks', data, {})).toBeNull();
  });
});
