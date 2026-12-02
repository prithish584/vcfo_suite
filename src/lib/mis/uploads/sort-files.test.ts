import { describe, expect, it, vi } from 'vitest';
import { stageSortedFiles, type MonthFile, type SortDeps } from './sort-files';

type Staged = { kind: string; from: string };
class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const file = (fileName: string): MonthFile => ({ fileName, bytes: new Uint8Array([1]) });

/** Files named "pay…" or "timesheet…" are entomo files; "tb…" is a trial balance; "sales…" a sales file; anything else is refused. */
const deps = (over: Partial<SortDeps<Staged>> = {}): SortDeps<Staged> => ({
  isEntomo: async (f) => /^(pay|timesheet)/.test(f.fileName),
  stageAccounts: vi.fn(async (f: MonthFile) => {
    if (f.fileName.startsWith('tb')) return { kind: 'tb', from: f.fileName };
    if (f.fileName.startsWith('sales')) return { kind: 'sales', from: f.fileName };
    throw new Refused('not_accounts_file');
  }),
  stageTimesheet: vi.fn(async (files: MonthFile[]) => ({ kind: 'timesheet', from: files.map((f) => f.fileName).join(' + ') })),
  refusalCode: (e) => (e instanceof Refused ? e.code : null),
  kindOf: (s) => s.kind,
  ...over,
});

describe('stageSortedFiles', () => {
  it('stages each file as what it is: the entomo files together, the others one by one, trial balance first', async () => {
    const d = deps();
    const out = await stageSortedFiles([file('timesheet.xlsx'), file('sales.xlsx'), file('pay.xlsx'), file('tb.xlsx')], d);
    expect(out.staged).toEqual([
      { kind: 'tb', from: 'tb.xlsx' },
      { kind: 'sales', from: 'sales.xlsx' },
      { kind: 'timesheet', from: 'timesheet.xlsx + pay.xlsx' },
    ]);
    expect(out.skipped).toEqual([]);
    expect(out.firstRefusal).toBeNull();
    expect(d.stageTimesheet).toHaveBeenCalledTimes(1);
    expect(d.stageAccounts).toHaveBeenCalledTimes(2);
  });

  it('leaves out a file it cannot use and names it, as long as another file was staged', async () => {
    const out = await stageSortedFiles([file('notes.xlsx'), file('tb.xlsx')], deps());
    expect(out.staged).toEqual([{ kind: 'tb', from: 'tb.xlsx' }]);
    expect(out.skipped).toEqual([{ fileName: 'notes.xlsx', error: 'not_accounts_file' }]);
    expect(out.firstRefusal).toBeNull();
  });

  it('names both entomo files when the pair is refused, and still stages the accounts files', async () => {
    const d = deps({ stageTimesheet: vi.fn(async () => Promise.reject(new Refused('need_pay_register'))) });
    const out = await stageSortedFiles([file('timesheet-1.xlsx'), file('timesheet-2.xlsx'), file('tb.xlsx')], d);
    expect(out.staged).toEqual([{ kind: 'tb', from: 'tb.xlsx' }]);
    expect(out.skipped).toEqual([{ fileName: 'timesheet-1.xlsx + timesheet-2.xlsx', error: 'need_pay_register' }]);
  });

  it('gives the first refusal when nothing could be staged, and throws any other failure on', async () => {
    const none = await stageSortedFiles([file('notes.xlsx'), file('other.xlsx')], deps());
    expect(none.staged).toEqual([]);
    expect(none.firstRefusal).toBe('not_accounts_file');
    const broken = deps({ stageAccounts: vi.fn(async () => Promise.reject(new Error('storage is down'))) });
    await expect(stageSortedFiles([file('tb.xlsx')], broken)).rejects.toThrow('storage is down');
  });
});
