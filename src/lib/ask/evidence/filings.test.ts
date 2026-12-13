import { describe, expect, it } from 'vitest';
import { answerBlockSchema } from '@/data/ask/blocks';
import type { EvidenceFileView } from '@/db/repositories/compliance-evidence';
import { filingsInRange, filingsList, filingsTable, periodMonth } from './filings';

/** The crawl's files grouped into filings for a range of months, and how the chat shows them. */

let n = 0;
function file(over: Partial<EvidenceFileView>): EvidenceFileView {
  n += 1;
  return {
    id: `f${n}`,
    path: `GST/GSTR 3B/f${n}.pdf`,
    name: `f${n}.pdf`,
    size: 1000,
    kind: 'acknowledgement',
    family: 'gst',
    obligationId: 'gst-gstr-3b',
    obligationName: 'GSTR-3B',
    periodKey: 'gst-gstr-3b|m|2026-06',
    periodLabel: 'Jun 2026',
    instanceId: 'i1',
    instanceStatus: 'pending',
    instanceFiledOn: null,
    facts: {},
    proposedFiledOn: null,
    outcome: 'proposed',
    message: null,
    excluded: false,
    webUrl: null,
    ...over,
  };
}

const range = { from: '2026-06', to: '2026-11' };

describe('periodMonth', () => {
  it('reads a month, a period end and a financial year', () => {
    expect(periodMonth('gst-gstr-3b|m|2026-06')).toBe('2026-06');
    expect(periodMonth('tds-24q|p|2026-09-30')).toBe('2026-09');
    expect(periodMonth('mca-aoc4|fy|2026-27')).toBe('2027-03');
    expect(periodMonth(null)).toBeNull();
  });
});

describe('filingsInRange', () => {
  it('makes one row per filing, in month order, with the strongest reference and the proposed date', () => {
    const files = [
      file({ periodKey: 'gst-gstr-3b|m|2026-07', periodLabel: 'Jul 2026', kind: 'challan', facts: { challanCin: { bsrCode: '1', depositDate: '2026-08-18', serial: '2', cin: '0001234180820260002' } } }),
      file({ periodKey: 'gst-gstr-3b|m|2026-07', periodLabel: 'Jul 2026', facts: { arn: 'AA0707260123456' }, proposedFiledOn: '2026-08-20' }),
      file({ periodKey: 'gst-gstr-3b|m|2026-06', proposedFiledOn: '2026-07-19' }),
    ];
    const rows = filingsInRange(files, range, 'review');
    expect(rows.map((r) => [r.period, r.proofs, r.reference, r.filedOn])).toEqual([
      ['Jun 2026', 1, null, '19 Jul 2026'],
      ['Jul 2026', 2, 'AA0707260123456', '20 Aug 2026'],
    ]);
    expect(rows[1]!.status).toBe('Attach proof and mark filed on 20 Aug 2026');
    expect(rows[1]!.fileIds).toHaveLength(2);
  });

  it('leaves out files outside the months, excluded at review, workings and unmapped files', () => {
    const files = [
      file({ periodKey: 'gst-gstr-3b|m|2026-05' }),
      file({ periodKey: 'gst-gstr-3b|m|2026-12' }),
      file({ excluded: true }),
      file({ outcome: 'skipped' }),
      file({ outcome: 'unmapped', periodKey: null }),
    ];
    expect(filingsInRange(files, range, 'review')).toEqual([]);
    expect(filingsInRange(files, { from: null, to: null }, 'review').map((r) => r.month)).toEqual(['2026-05', '2026-12']);
  });

  it('says what an apply did, and names a conflict with the date already on record', () => {
    const files = [file({ outcome: 'filed_date_set' }), file({ periodKey: 'gst-gstr-3b|m|2026-08', periodLabel: 'Aug 2026', outcome: 'conflict', instanceFiledOn: '2026-09-18' })];
    const rows = filingsInRange(files, range, 'applied');
    expect(rows.map((r) => r.status)).toEqual(['Proof attached, marked filed', 'Conflict: already filed on 18 Sep 2026']);
  });
});

describe('filingsTable and filingsList', () => {
  const many = Array.from({ length: 25 }, (_, i) =>
    file({ obligationName: `Form ${String(i).padStart(2, '0')}`, periodKey: `gst-gstr-3b|m|2026-${String(6 + (i % 6)).padStart(2, '0')}`, obligationId: `x${i}` }),
  ).map((f, i) => ({ ...f, periodKey: `x${i}|m|${f.periodKey!.split('|')[2]}` }));

  it('draws a valid table of at most 20 rows whose title counts them all', () => {
    const rows = filingsInRange(many, range, 'review');
    const table = filingsTable(rows, range);
    expect(answerBlockSchema.safeParse(table).success).toBe(true);
    expect(table!.rows).toHaveLength(20);
    expect(table!.title).toBe('Filings, Jun 2026 to Nov 2026 (20 of 25)');
    expect(table!.columns).toEqual(['Filing', 'Period', 'Filed on', 'Reference', 'Proofs', 'What happens']);
    expect(filingsTable([], range)).toBeNull();
  });

  it('names ten filings for the agent and counts the rest', () => {
    const rows = filingsInRange(many, range, 'review');
    expect(filingsList(rows)).toMatch(/; and 15 more$/);
    expect(filingsList(rows).split('; ').length).toBe(11);
  });
});
