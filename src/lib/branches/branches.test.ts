import { describe, expect, it } from 'vitest';

import { stateOfGstin, stateRule, stateRules } from '@/data/state-rules';
import { generateComplianceInstances, type GenerateInstancesInput } from '@/lib/compliance/generate-instances';
import {
  branchKey,
  branchRollups,
  branchRunRows,
  branchRuns,
  branchScopeUnits,
  branchSuggestions,
  gstinProblem,
  gstModeFor,
  keysForBranch,
  obligationLevel,
  parseKey,
  stateKey,
  validateBranches,
  worstHealth,
  type BranchLike,
} from '@/lib/branches';

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const hq: BranchLike = { id: ID(1), name: 'Head office', kind: 'office', stateCode: 'TG', isHeadOffice: true, staffCount: 40, openedOn: '2024-04-01' };
const blr: BranchLike = { id: ID(2), name: 'Bengaluru', kind: 'office', stateCode: 'KA', isHeadOffice: false, staffCount: 12, contractStaffCount: 25, openedOn: '2026-04-01' };
const mys: BranchLike = { id: ID(3), name: 'Mysuru', kind: 'warehouse', stateCode: 'KA', isHeadOffice: false, staffCount: 0, openedOn: '2026-06-01' };
const sec: BranchLike = { id: ID(4), name: 'Secunderabad', kind: 'shop', stateCode: 'TG', isHeadOffice: false, staffCount: 5, openedOn: '2025-01-01' };
const del: BranchLike = { id: ID(5), name: 'Delhi', kind: 'office', stateCode: 'DL', isHeadOffice: false, staffCount: 3, openedOn: '2025-04-01', closedOn: '2026-09-30' };

const ALL = [hq, blr, mys, sec, del];
const COMPANY_ON = new Set(['gst-gstr-1', 'gst-gstr-3b', 'gst-gstr-9', 'pt-monthly', 'labour-registers']);

describe('state rules', () => {
  it('lists the same states as the labour registers picker, each marked to check', () => {
    expect(stateRules()).toHaveLength(35);
    expect(stateRules().every((r) => r.checkBeforeGoLive)).toBe(true);
  });
  it('reads the state from a GSTIN', () => {
    expect(stateOfGstin('29ABCDE1234F1Z5')?.code).toBe('KA');
    expect(stateOfGstin('38ABCDE1234F1Z5')?.code).toBe('JK');
    expect(stateRule('dl')?.pt).toBe(false);
  });
});

describe('keys and levels', () => {
  it('names a state and a branch', () => {
    expect(stateKey('ka')).toBe('st:KA');
    expect(parseKey(branchKey(ID(2)))).toEqual({ kind: 'branch', branchId: ID(2) });
    expect(parseKey('')).toEqual({ kind: 'company' });
    expect(parseKey('st:karnataka')).toBeNull();
  });
  it('keeps PAN-level filings with the company', () => {
    expect(obligationLevel('gst-gstr-3b')).toBe('state');
    expect(obligationLevel('labour-registers')).toBe('branch');
    expect(obligationLevel('it-itr')).toBe('company');
  });
});

describe('GST', () => {
  it('asks for a new GSTIN in a new state and an additional place in a registered one', () => {
    expect(gstModeFor([hq], 'KA')).toBe('new_gstin');
    expect(gstModeFor([hq, blr], 'KA', ID(3))).toBe('additional_place');
    expect(gstModeFor([hq, { ...del, closedOn: null }], 'DL')).toBe('additional_place');
    expect(gstModeFor([hq, { ...del, closedOn: '2026-09-30' }], 'DL', 'new')).toBe('new_gstin');
  });
  it('checks the GSTIN against the state and the PAN', () => {
    expect(gstinProblem('', 'KA')).toBeNull();
    expect(gstinProblem('29ABCDE1234F1Z5', 'KA', 'ABCDE1234F')).toBeNull();
    expect(gstinProblem('36ABCDE1234F1Z5', 'KA')).toMatch(/Telangana/);
    expect(gstinProblem('29ABCDE1234F1Z5', 'KA', 'ZZZZZ9999Z')).toMatch(/PAN/);
    expect(gstinProblem('29ABC', 'KA')).toMatch(/15 characters/);
  });
});

describe('suggestions', () => {
  it('prompts POSH at 10 staff and contract labour at 20 contract staff', () => {
    const items = branchSuggestions(blr, ALL).map((s) => s.item);
    expect(items).toEqual(['gst', 'se', 'pt', 'lwf', 'posh', 'clra']);
    expect(branchSuggestions({ ...blr, staffCount: 9, contractStaffCount: 19 }, ALL).map((s) => s.item)).not.toContain('posh');
  });
  it('asks no GST question for the head office and none for PT in Delhi', () => {
    expect(branchSuggestions(hq, ALL).map((s) => s.item)).not.toContain('gst');
    expect(branchSuggestions(del, ALL).map((s) => s.item)).not.toContain('pt');
  });
});

describe('validate', () => {
  it('accepts a good set', () => {
    expect(validateBranches(ALL)).toEqual([]);
  });
  it('needs one head office, unique names and an open head office', () => {
    expect(validateBranches([blr]).map((p) => p.field)).toEqual(['isHeadOffice']);
    expect(validateBranches([hq, { ...blr, isHeadOffice: true }]).map((p) => p.field)).toContain('isHeadOffice');
    expect(validateBranches([hq, { ...blr, name: ' head  OFFICE ' }]).map((p) => p.field)).toEqual(['name']);
    expect(validateBranches([{ ...hq, closedOn: '2026-12-01' }]).map((p) => p.field)).toEqual(['closedOn']);
    expect(validateBranches([hq, { ...blr, closedOn: '2025-01-01' }]).map((p) => p.field)).toEqual(['closedOn']);
    expect(validateBranches([hq, { ...blr, staffCount: -1 }]).map((p) => p.field)).toEqual(['staffCount']);
    expect(validateBranches([hq, { ...blr, stateCode: 'XX' }]).map((p) => p.field)).toEqual(['stateCode']);
  });
});

describe('scope', () => {
  const units = branchScopeUnits({ branches: ALL, scope: [], companyOn: COMPANY_ON });

  it('adds the extra states and branches, never the head office or its state', () => {
    expect(units.map((u) => u.key)).toEqual(['st:DL', 'st:KA', branchKey(ID(2)), branchKey(ID(3)), branchKey(ID(4)), branchKey(ID(5))]);
    expect(branchScopeUnits({ branches: [blr], scope: [], companyOn: COMPANY_ON })).toEqual([]);
  });
  it('defaults GST from the company, PT and LWF from the state', () => {
    const ka = units.find((u) => u.key === 'st:KA')!;
    const on = (id: string) => ka.lines.find((l) => l.obligationId === id)!.on;
    expect(on('gst-gstr-3b')).toBe(true);
    expect(on('gst-gstr-9c')).toBe(false);
    expect(on('pt-monthly')).toBe(true);
    expect(on('lwf-annual')).toBe(true);
    expect(ka.lines.find((l) => l.obligationId === 'pt-monthly')!.params).toEqual({ state: 'Karnataka', dueDay: 20 });
    const dl = units.find((u) => u.key === 'st:DL')!;
    expect(dl.lines.find((l) => l.obligationId === 'pt-monthly')!.on).toBe(false);
    expect(dl.closedOn).toBe('2026-09-30');
  });
  it('keeps registers only where staff work', () => {
    const regs = (id: string) => units.find((u) => u.branchId === id)!.lines.find((l) => l.obligationId === 'labour-registers')!.on;
    expect(regs(ID(2))).toBe(true);
    expect(regs(ID(3))).toBe(false);
  });
  it('lets a saved row win', () => {
    const saved = branchScopeUnits({
      branches: ALL,
      scope: [{ scopeKey: 'st:KA', obligationId: 'gst-gstr-3b', mode: 'exclude' }, { scopeKey: 'st:KA', obligationId: 'pt-monthly', mode: 'include', params: { dueDay: 15 } }],
      companyOn: COMPANY_ON,
    });
    const ka = saved.find((u) => u.key === 'st:KA')!;
    const line = (id: string) => ka.lines.find((l) => l.obligationId === id)!;
    expect(line('gst-gstr-3b')).toMatchObject({ on: false, defaultOn: true, source: 'scope' });
    expect(line('pt-monthly').params).toEqual({ state: 'Karnataka', dueDay: 15 });
  });
});

describe('generate', () => {
  const base: GenerateInstancesInput = {
    engagementId: 'eng-1',
    entityLegalForm: 'company',
    ownerId: 'owner',
    asOfDate: new Date('2026-12-01'),
    assumeRegistered: true,
    triggers: { incorporationDate: '2024-04-01' },
    profile: [{ obligationId: 'pt-monthly', mode: 'include' }],
  };
  const units = branchScopeUnits({ branches: ALL, scope: [], companyOn: COMPANY_ON });
  const runs = branchRuns(base, units, [{ scopeKey: 'st:KA', item: 'gst', status: 'held', registeredOn: '2026-05-10' }]);
  const rows = runs.flatMap((run) => branchRunRows(run, generateComplianceInstances(run.input)));

  it("files only the unit's own filings, tagged with its key", () => {
    const keys = new Set(rows.map((r) => r.branchKey));
    expect(keys.has('st:KA')).toBe(true);
    expect(keys.has(branchKey(ID(3)))).toBe(false);
    const ka = rows.filter((r) => r.branchKey === 'st:KA');
    expect(new Set(ka.map((r) => r.obligationId))).toEqual(new Set(['gst-gstr-1', 'gst-gstr-3b', 'gst-gstr-9', 'pt-monthly', 'lwf-annual']));
    expect(rows.some((r) => r.obligationId === 'it-tds-payment')).toBe(false);
  });
  it('starts GST at the registration date and PT on the state due day', () => {
    const gst = rows.filter((r) => r.branchKey === 'st:KA' && r.obligationId === 'gst-gstr-3b').map((r) => r.periodStart ?? r.dueDate).sort();
    expect(gst[0]! >= '2026-05-01').toBe(true);
    const pt = rows.find((r) => r.branchKey === 'st:KA' && r.obligationId === 'pt-monthly')!;
    expect(pt.dueDate.slice(8)).toBe('20');
  });
  it('stops a closed state at its closing day', () => {
    const dl = rows.filter((r) => r.branchKey === 'st:DL');
    expect(dl.length).toBeGreaterThan(0);
    expect(dl.every((r) => (r.periodStart ?? r.dueDate) <= '2026-09-30')).toBe(true);
  });
});

describe('roll-up', () => {
  const today = '2026-12-16';
  const rows = [
    { branchKey: '', obligationId: 'gst-gstr-3b', filing: 'GSTR-3B', dueDate: '2026-12-20', status: 'upcoming' },
    { branchKey: 'st:KA', obligationId: 'pt-monthly', filing: 'PT', dueDate: '2026-11-20', status: 'overdue' },
    { branchKey: branchKey(ID(2)), obligationId: 'labour-registers', filing: 'Registers', dueDate: '2027-02-10', status: 'upcoming' },
    { branchKey: 'st:KA', obligationId: 'gst-gstr-1', filing: 'GSTR-1', dueDate: '2026-11-11', status: 'filed', filedOn: '2026-11-10' },
    { branchKey: branchKey(ID(4)), obligationId: 'labour-registers', filing: 'Registers', dueDate: '2026-11-10', status: 'overdue', stage: 'not-applicable' },
  ];
  const head = ALL.find((b) => b.isHeadOffice);

  it("rolls a branch's state into its status, worst first", () => {
    const [h, b, , s] = branchRollups(ALL, rows, today);
    expect(h).toMatchObject({ health: 'due_soon', dueSoon: 1, next: { filing: 'GSTR-3B', dueDate: '2026-12-20' } });
    expect(b).toMatchObject({ health: 'overdue', overdue: 1, filed: 1, total: 3 });
    expect(s).toMatchObject({ health: 'none', total: 0 });
  });
  it('gives a branch in the head office state only its own filings', () => {
    expect(keysForBranch(sec, head)).toEqual([branchKey(ID(4))]);
    expect(keysForBranch(blr, head)).toEqual([branchKey(ID(2)), 'st:KA']);
  });
  it('picks the worst health', () => {
    expect(worstHealth(['on_track', 'overdue', 'due_soon'])).toBe('overdue');
    expect(worstHealth([])).toBe('none');
  });
});
