// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', () => ({ db: {} }));
const { monthRatesFrom, ratesNeededFor } = await import('./fx');

/** A month's USD rates from the firm's daily rates: the mean of the month's days, and the month-end rate. */

const row = (rateDate: string, rate: string, source = 'fbil') => ({ currency: 'USD', rateDate, rate, source });

describe('monthRatesFrom', () => {
  it('averages the days of the month and takes the last day on or before month end, a manual rate winning its day', () => {
    const rates = monthRatesFrom(
      [row('2026-10-30', '83.00'), row('2026-11-03', '84.00'), row('2026-11-14', '84.50'), row('2026-11-14', '86.00', 'manual'), row('2026-11-27', '85.00')],
      ['2026-11'],
    );
    expect(rates['2026-11']).toEqual({ avg: (84 + 86 + 85) / 3, close: 85 });
  });

  it('has no rate for a month without a daily rate in it', () => {
    expect(monthRatesFrom([row('2026-10-30', '83.00')], ['2026-11'])['2026-11']).toBeNull();
  });

  it('needs the year so far and the month before', () => {
    expect(ratesNeededFor('2026-05')).toEqual(['2026-04', '2026-05']);
    expect(ratesNeededFor('2026-04')).toEqual(['2026-03', '2026-04']);
  });
});
