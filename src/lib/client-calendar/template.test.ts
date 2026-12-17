import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { parseClientCalendarWorkbook } from './parse';
import { resolveClientCalendarRows } from './resolve';

/** The template staff download (public/templates). Its sample rows must read and map. */
const TEMPLATE = 'public/templates/client-calendar-input.xlsx';

describe('the client calendar template', () => {
  it('loads, although its cell notes have links ExcelJS cannot follow', async () => {
    const parsed = await parseClientCalendarWorkbook(readFileSync(TEMPLATE));
    expect(parsed.errors).toEqual([]);
    expect(parsed.client?.name).toBeTruthy();
    expect(parsed.rows.length).toBeGreaterThan(100);
  });

  it('maps every sample filing except the meetings, and puts the branch copies on their state', async () => {
    const parsed = await parseClientCalendarWorkbook(readFileSync(TEMPLATE));
    const { rows, summary } = resolveClientCalendarRows(parsed.rows, {
      branches: [{ id: 'b1', name: 'Bengaluru Branch', stateCode: 'KA', isHeadOffice: false }],
      homeState: null,
      team: {},
      periods: [],
    });
    const untracked = new Set(rows.filter((r) => r.outcome === 'not_tracked').map((r) => r.title));
    expect([...untracked].sort()).toEqual(['Annual General Meeting', 'Board Meeting']);
    expect(summary.missingObligations.map((m) => m.obligationId)).toEqual(expect.arrayContaining(['gst-gstr-1', 'gst-gstr-3b', 'pt-monthly', 'labour-pf-payment']));
    const branchGst = rows.find((r) => r.title.startsWith('GSTR-3B') && r.title.includes('Bengaluru'));
    expect(branchGst?.branchKey).toBe('st:KA');
  });
});
