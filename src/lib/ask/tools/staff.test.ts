import { describe, expect, it } from 'vitest';
import type { Engagement } from '@/data/engagements';
import type { FilingRow } from '@/lib/compliance/filings';
import { openStepTitles } from '@/lib/client/client-overview';
import { missingSentence, STAFF_TOOLS, SUMMARY_LIST_MAX, type StaffData } from './staff';

/**
 * "What is still missing for WebPT India?" answered "4 steps open and 14 filings overdue" with no
 * names (production, 13 Dec 2026). `getProjectSummary` now names the open steps and the overdue
 * filings (form, period, due date), ten of each, then "and N more".
 */

const webpt = {
  dbId: 'db-webpt',
  engagement: { id: 'webpt', slug: 'webpt-india', companyName: 'WebPT India Private Limited', stage: 'Operational Readiness', health: 'on-track' } as Engagement,
  state: {},
};

function filing(i: number, over: Partial<FilingRow> = {}): FilingRow {
  const month = String(4 + (i % 8)).padStart(2, '0');
  return {
    id: `f${i}`,
    engagementId: 'db-webpt',
    companyName: 'WebPT India Private Limited',
    compliance: 'GST',
    particular: i % 2 ? 'GSTR-3B' : 'GSTR-1',
    authority: 'GSTN',
    frequency: 'monthly',
    dueDate: `2026-${month}-${String(10 + i).padStart(2, '0')}`,
    filedOn: null,
    periodLabel: `Period ${i}`,
    fyLabel: 'FY 2026-27',
    rawStatus: 'pending',
    obligationId: 'gst-gstr-3b',
    windowFrom: null,
    windowTo: null,
    ...over,
  };
}

const data = (filings: FilingRow[]): StaffData => ({ engagements: [webpt], filings, now: new Date('2026-12-13T10:00:00Z') });
const summary = async (d: StaffData) => (await STAFF_TOOLS.getProjectSummary!.run(d, { project: 'WebPT' })) as Record<string, unknown>;

describe('getProjectSummary names what is missing', () => {
  it('names the open steps, the same ones the count counts', async () => {
    const out = await summary(data([]));
    const open = openStepTitles({});
    expect(Number(out.totalSteps) - Number(out.completedSteps)).toBe(open.length);
    expect(out.openSteps).toEqual(open.slice(0, SUMMARY_LIST_MAX));
    expect(out.missing).toMatch(new RegExp(`^${open.length} steps open: ${open[0]}; `));
  });

  it('names the overdue filings as form, period and due date, oldest first, ten and then "and N more"', async () => {
    const filings = [...Array.from({ length: 14 }, (_, i) => filing(i)), filing(20, { filedOn: '2026-05-01' }), filing(21, { dueDate: '2027-01-20' })];
    const out = await summary(data(filings));
    expect(out.overdueFilings).toBe(14);
    const list = out.overdueList as Array<{ form: string; period: string; dueDate: string }>;
    expect(list).toHaveLength(10);
    expect(list.map((f) => f.dueDate)).toEqual([...list.map((f) => f.dueDate)].sort());
    expect(String(out.missing)).toMatch(/14 filings overdue: GSTR-1 for Period 0, due 10 Apr 2026; /);
    expect(String(out.missing)).toMatch(/; and 4 more\.$/);
  });
});

describe('missingSentence', () => {
  it('says so when nothing is missing, and counts one of each in the singular', () => {
    expect(missingSentence({ openSteps: [], openStepCount: 0, overdue: [], overdueCount: 0 })).toBe('No step is open and no filing is overdue.');
    expect(missingSentence({ openSteps: ['Mark live'], openStepCount: 1, overdue: [{ form: 'GSTR-3B', period: 'Oct 2026', dueDate: '2026-11-20' }], overdueCount: 1 })).toBe(
      '1 step open: Mark live. 1 filing overdue: GSTR-3B for Oct 2026, due 20 Nov 2026.',
    );
  });
});
