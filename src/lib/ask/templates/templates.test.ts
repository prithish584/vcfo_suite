import { describe, expect, it } from 'vitest';
import { answerBlockSchema, CLIENT_BLOCK_TYPES, MAX_ANSWER_BLOCKS, STAFF_BLOCK_TYPES, type AnswerBlock } from '@/data/ask/blocks';
import type { CompactBlock, TemplateContext, ToolResultRecord } from './define';
import { hydrateBlocks } from './hydrate';
import { getTemplate, TEMPLATES, templatePrompt, templatesForShell } from './registry';

const TOOL_RESULTS: ToolResultRecord[] = [
  {
    name: 'listWaitingOnClient',
    input: {},
    result: {
      count: 7,
      top: [
        { engagementId: 'acme', company: 'Acme India Private Limited', stepId: 'pre-14', stepTitle: 'Registered Office Address', daysWaiting: 9 },
        { engagementId: 'kestrel', company: 'Kestrel Foods LLP', stepId: 'pre-1', stepTitle: 'Client Details', daysWaiting: null },
      ],
    },
  },
  {
    name: 'listPendingApprovals',
    input: {},
    result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India Private Limited', stepId: 'pre-2', stepTitle: 'Board Resolution', kind: 'board_resolution', daysWaiting: 3 }] },
  },
  {
    name: 'listOverdueAndDueSoon',
    input: { days: 7 },
    result: { count: 1, top: [{ engagementId: 'acme', company: 'Acme India Private Limited', item: 'GSTR-3B', dueDate: '2026-10-20', overdue: true }] },
  },
  {
    name: 'getProjectSummary',
    input: { project: 'acme' },
    result: {
      engagementId: 'acme',
      company: 'Acme India Private Limited',
      stage: 'Incorporation',
      health: 'at-risk',
      currentStep: { stepId: 'pre-14', title: 'Registered Office Address', phase: 'SPICe+ Part B' },
      blocker: 'Client pending',
      completedSteps: 6,
      totalSteps: 40,
      overdueFilings: 2,
    },
  },
  { name: 'getFirmPulse', input: {}, result: { activeProjects: 12, waitingOnClients: 4, pendingApprovals: 0, overdueFilings: 3 } },
  {
    name: 'listVaultDocuments',
    input: { company: 'acme' },
    result: { engagementId: 'acme', company: 'Acme India Private Limited', count: 1, files: [{ fileName: 'Lease deed.pdf', category: 'address-proof', step: null, sharedWithClient: true, review: 'approved', added: '2026-10-01' }] },
  },
];

const staff: TemplateContext = { shell: 'admin', toolResults: TOOL_RESULTS, linkBase: '/app/admin' };
const client: TemplateContext = { shell: 'client', toolResults: TOOL_RESULTS };

/** One sample of compact model output per template. */
const SAMPLES: Record<AnswerBlock['type'], CompactBlock> = {
  text: { t: 'text', s: 'The lease deed is the only paper still to come.' },
  kpis: { t: 'kpis', i: ['Active projects|12', 'Overdue filings|3|bad|across the firm'] },
  records: { t: 'records', s: 'Waiting on the client', i: ['acme:pre-14', 'kestrel'] },
  table: { t: 'table', s: 'Fees', i: ['Form|Fee', 'INC-20A|500', 'ADT-1|300', '=Total|800'] },
  decision: { t: 'decision', s: 'Should the company register for GST now?', i: ['Turnover so far', 'Whether customers need a GST invoice'] },
  checklist: { t: 'checklist', s: 'Papers', i: ['Lease deed|missing|from the landlord', 'NOC|done'] },
  deadlines: { t: 'deadlines', i: ['listOverdueAndDueSoon'] },
  clientBrief: { t: 'clientBrief', i: ['acme'] },
  ledger: { t: 'ledger', s: 'Receivables', i: ['Invoice 12|₹40,000|Acme|bad', '=Total|₹40,000'] },
  agentRun: { t: 'agentRun', s: 'GST registration|Waiting|warn|Acme India|the OTP', i: ['Read papers|done', 'Fill Part A|now', 'Submit|next'] },
  approvals: { t: 'approvals', i: ['acme:pre-2'] },
  draft: { t: 'draft', s: 'email|the client|Reminder: lease deed', i: ['Hello,', 'Please upload the lease deed.'] },
  sources: { t: 'sources', i: ['Lease deed.pdf', 'Companies Act|rule|p. 4'] },
};

describe('template registry', () => {
  it('has one template for every block type', () => {
    const types = answerBlockSchema.options.map((o) => o.shape.type.value).sort();
    expect(TEMPLATES.map((t) => t.id).sort()).toEqual(types);
    for (const type of types) expect(getTemplate(type)?.id).toBe(type);
  });

  it('offers each shell exactly the block types it may receive', () => {
    expect(templatesForShell('client').map((t) => t.id).sort()).toEqual([...CLIENT_BLOCK_TYPES].sort());
    expect(templatesForShell('admin').map((t) => t.id).sort()).toEqual([...STAFF_BLOCK_TYPES].sort());
  });

  it('describes every template to the model in one line, and no staff template to a client', () => {
    const prompt = templatePrompt('client');
    for (const type of CLIENT_BLOCK_TYPES) expect(prompt).toContain(`- ${type}: `);
    expect(prompt).not.toContain('- records: ');
    expect(prompt).not.toContain('- approvals: ');
    expect(templatePrompt('admin')).toContain('- records: ');
    expect(templatePrompt('admin').split('\n').length).toBe(TEMPLATES.length + 4);
  });

  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s hydrates its sample into a valid block', (id, template) => {
    const slots = template.slots.parse(SAMPLES[id]);
    const block = template.hydrate(slots, staff);
    expect(block, id).not.toBeNull();
    expect(answerBlockSchema.safeParse(block).success, id).toBe(true);
    expect(block?.type).toBe(id);
  });
});

describe('hydrateBlocks', () => {
  it('draws a record card from the tool row, not from the model', () => {
    const [block] = hydrateBlocks([{ t: 'records', i: ['acme:pre-14'] }], staff);
    expect(block).toMatchObject({
      type: 'records',
      items: [{ id: 'acme:pre-14', title: 'Acme India Private Limited', sub: 'Registered Office Address', status: 'Waiting 9 days', tone: 'bad' }],
    });
    const href = (block as Extract<AnswerBlock, { type: 'records' }>).items[0]!.href;
    expect(href).toMatch(/^\/app\/admin\/projects\/acme\/step\//);
  });

  it('takes a tool name for every row it returned, with the full count', () => {
    const [block] = hydrateBlocks([{ t: 'records', i: ['listWaitingOnClient'] }], staff);
    expect(block).toMatchObject({ type: 'records', title: 'Waiting on the client', total: 7 });
    expect((block as Extract<AnswerBlock, { type: 'records' }>).items).toHaveLength(2);
  });

  it('drops an id no tool returned, and the block when nothing is left', () => {
    const [block] = hydrateBlocks([{ t: 'records', i: ['kestrel', 'someone-elses-client'] }], staff);
    expect((block as Extract<AnswerBlock, { type: 'records' }>).items.map((i) => i.title)).toEqual(['Kestrel Foods LLP']);
    expect(hydrateBlocks([{ t: 'records', i: ['someone-elses-client'] }], staff)).toEqual([]);
    expect(hydrateBlocks([{ t: 'approvals', i: ['nope:pre-2'] }], staff)).toEqual([]);
    expect(hydrateBlocks([{ t: 'clientBrief', i: ['nope'] }], staff)).toEqual([]);
    // A bare word in a deadline or a checklist list is an id, never a label.
    expect(hydrateBlocks([{ t: 'deadlines', i: ['invented'] }, { t: 'checklist', i: ['invented'] }], staff)).toEqual([]);
  });

  it('fills approvals, deadlines, the client brief and the firm counts from tool results', () => {
    const blocks = hydrateBlocks([{ t: 'approvals', i: ['acme:pre-2'] }, { t: 'deadlines', i: ['acme'] }, { t: 'clientBrief' }, { t: 'kpis', i: ['getFirmPulse'] }], staff);
    expect(blocks.map((b) => b.type)).toEqual(['approvals', 'deadlines', 'clientBrief', 'kpis']);
    expect(blocks[0]).toMatchObject({ items: [{ id: 'acme:pre-2', kind: 'Board resolution', title: 'Board Resolution' }] });
    expect(blocks[1]).toMatchObject({ items: [{ label: 'GSTR-3B', date: '20 Oct 2026', tone: 'bad' }] });
    expect(blocks[2]).toMatchObject({ company: 'Acme India Private Limited', status: 'At risk', tone: 'warn', next: 'Registered Office Address', href: '/app/admin/projects/acme' });
    expect(blocks[3]).toMatchObject({ items: [{ label: 'Active projects', value: '12' }, { label: 'Waiting on clients', value: '4', tone: 'warn' }, { label: 'Pending approvals', value: '0' }, { label: 'Overdue filings', value: '3', tone: 'bad' }] });
  });

  it('never gives a client a staff-only template, and never a project link', () => {
    const blocks = hydrateBlocks([{ t: 'records', i: ['acme'] }, { t: 'approvals', i: ['acme:pre-2'] }, { t: 'ledger', i: ['A|₹1'] }, { t: 'draft', s: 'email|x|y', i: ['z'] }, { t: 'deadlines', i: ['acme'] }], client);
    expect(blocks.map((b) => b.type)).toEqual(['deadlines']);
    expect(JSON.stringify(blocks)).not.toContain('href');
  });

  it('does not throw on pipe strings with a missing part or extra pipes', () => {
    const odd = ['', '|', '||||', 'label', 'label|', '|value', 'a|b|c|d|e|f|g|h', '=|', '=', 'a|b|notatone|sub|more'];
    const compact = ['kpis', 'table', 'ledger', 'checklist', 'deadlines', 'sources', 'agentRun', 'draft', 'decision'].map((t) => ({ t, s: 'a|b|c|d|e|f|g', i: odd }));
    for (const one of compact) {
      expect(() => hydrateBlocks([one], staff)).not.toThrow();
      for (const block of hydrateBlocks([one], staff)) expect(answerBlockSchema.safeParse(block).success).toBe(true);
    }
    const [kpis] = hydrateBlocks([{ t: 'kpis', i: odd }], staff);
    expect(kpis).toMatchObject({ type: 'kpis', items: [{ label: 'a', value: 'b' }, { label: 'a', value: 'b', sub: 'sub' }] });
    const [table] = hydrateBlocks([{ t: 'table', i: ['A|B', 'only one', 'x|1|extra|cells', '=Total|1'] }], staff);
    expect(table).toMatchObject({ columns: ['A', 'B'], rows: [['only one', ''], ['x', '1']], totalRow: ['Total', '1'], numeric: [1] });
  });

  it('ignores anything that is not a compact block, and caps the list', () => {
    expect(hydrateBlocks(undefined, staff)).toEqual([]);
    expect(hydrateBlocks('records', staff)).toEqual([]);
    expect(hydrateBlocks([null, 4, { t: 'unknown' }, { s: 'no template' }, { t: 'text' }, { t: 'records', i: 'acme' }], staff)).toEqual([]);
    const many = Array.from({ length: 9 }, (_, n) => ({ t: 'text', s: `Paragraph ${n}` }));
    expect(hydrateBlocks(many, staff)).toHaveLength(MAX_ANSWER_BLOCKS);
  });

  it('masks an identity number in any text it places', () => {
    const blocks = hydrateBlocks([{ t: 'text', s: 'The PAN is ABCDE1234F.' }, { t: 'kpis', i: ['PAN|ABCDE1234F'] }], staff);
    expect(JSON.stringify(blocks)).not.toContain('ABCDE1234F');
  });
});
