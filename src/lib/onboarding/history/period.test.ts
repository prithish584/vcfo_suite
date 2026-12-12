import { describe, expect, it } from 'vitest';
import { endsBeforeGoLive, historyPeriodOf, historyPeriodOfKey, isMonth } from '@/lib/onboarding/history/period';
import { periodShapeFor } from '@/lib/onboarding/tracker/resolve';

/**
 * The period of a filing done before go-live: its key matches the live calendar's key, so a period
 * is never both history and a live task.
 */
describe('history periods', () => {
  it('reads a month only in YYYY-MM form', () => {
    expect(isMonth('2026-03')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(isMonth('2026-3')).toBe(false);
  });

  it('gives a monthly return its month', () => {
    expect(periodShapeFor('gst-gstr-3b')).toBe('month');
    expect(historyPeriodOf('gst-gstr-3b', '2026-03')).toEqual({
      shape: 'month',
      periodKey: 'gst-gstr-3b|m|2026-03',
      periodLabel: 'Mar 2026',
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
    });
  });

  it('gives a quarterly return its quarter, keyed by the quarter end', () => {
    expect(periodShapeFor('it-tds-24q')).toBe('quarter');
    const q4 = historyPeriodOf('it-tds-24q', '2026-02');
    expect(q4).toMatchObject({ periodKey: 'it-tds-24q|p|2026-03-31', periodLabel: 'Q4 2025-26', periodStart: '2026-01-01', periodEnd: '2026-03-31' });
    const q1 = historyPeriodOf('it-tds-24q', '2025-05');
    expect(q1).toMatchObject({ periodKey: 'it-tds-24q|p|2025-06-30', periodLabel: 'Q1 2025-26', periodStart: '2025-04-01' });
    const q3 = historyPeriodOf('it-tds-24q', '2025-12');
    expect(q3).toMatchObject({ periodKey: 'it-tds-24q|p|2025-12-31', periodLabel: 'Q3 2025-26' });
  });

  it('returns null for a filing that is not in the catalogue or a bad month', () => {
    expect(historyPeriodOf('no-such-filing', '2026-03')).toBeNull();
    expect(historyPeriodOf('gst-gstr-3b', 'March')).toBeNull();
  });

  it('keeps only periods that end before the go-live day', () => {
    const march = historyPeriodOf('gst-gstr-3b', '2026-03')!;
    expect(endsBeforeGoLive(march, '2026-04-01')).toBe(true);
    expect(endsBeforeGoLive(march, '2026-03-01')).toBe(false);
    const q4 = historyPeriodOf('it-tds-24q', '2026-03')!;
    // The quarter ends 31 March, so a go-live of 1 March leaves it live.
    expect(endsBeforeGoLive(q4, '2026-03-01')).toBe(false);
    expect(endsBeforeGoLive(q4, '2026-04-01')).toBe(true);
  });

  it('labels a stored key', () => {
    expect(historyPeriodOfKey('gst-gstr-3b|m|2026-03')).toEqual({ periodLabel: 'Mar 2026', periodStart: '2026-03-01', periodEnd: '2026-03-31' });
    expect(historyPeriodOfKey('it-tds-24q|p|2026-03-31')).toMatchObject({ periodLabel: 'Q4 2025-26', periodEnd: '2026-03-31' });
    expect(historyPeriodOfKey('broken')).toBeNull();
  });
});
