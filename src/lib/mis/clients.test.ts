import { describe, expect, it } from 'vitest';
import { mergeClients, partyKey } from './clients';
import type { SalarySummary } from './model';

const salary = (customers: Array<[string, number, number, ('customer' | 'internal' | 'presales')?]>): SalarySummary => ({
  employees: 3,
  gross: 0,
  hours: 0,
  billableHours: 0,
  unallocated: 0,
  byLine: {},
  customers: customers.map(([customer, hours, cost, kind]) => ({ customer, hours, cost, kind: kind ?? 'customer', byLine: {} })),
});

describe('partyKey', () => {
  it('drops company suffixes and punctuation', () => {
    expect(partyKey('Acme Retail Pvt. Ltd.')).toBe('acmeretail');
    expect(partyKey('ACME RETAIL PRIVATE LIMITED')).toBe('acmeretail');
    expect(partyKey('Globex LLP')).toBe('globex');
  });
});

describe('mergeClients', () => {
  it('is null with neither a sales file nor client time', () => {
    expect(mergeClients(null, null)).toBeNull();
    expect(mergeClients(null, salary([['Internal', 10, 500, 'internal']]))).toBeNull();
  });

  it('without a sales file lists staff cost only, highest first', () => {
    const r = mergeClients(null, salary([['Globex', 10, 2000], ['Acme', 20, 5000], ['Bench', 5, 100, 'internal']]))!;
    expect(r.source).toBeNull();
    expect(r.revenue).toBeNull();
    expect(r.rows).toEqual([
      { customer: 'Acme', revenue: null, hours: 20, cost: 5000, margin: null },
      { customer: 'Globex', revenue: null, hours: 10, cost: 2000, margin: null },
    ]);
  });

  it('joins legal names to short timesheet names and keeps one-sided clients', () => {
    const r = mergeClients(
      {
        source: 'tally',
        parties: [
          { name: 'Acme Retail Private Limited', revenue: 985400 },
          { name: 'Initech Labs Pvt Ltd', revenue: 731900.5 },
          { name: 'Wayne Enterprises', revenue: 10000 },
        ],
      },
      salary([['Acme Retail', 376, 270114], ['Initech', 301, 210690], ['Umbrella Health', 268, 190210]]),
    )!;
    expect(r.source).toBe('tally');
    expect(r.revenue).toBe(1727300.5);
    expect(r.rows).toEqual([
      { customer: 'Acme Retail', revenue: 985400, hours: 376, cost: 270114, margin: 715286 },
      { customer: 'Initech', revenue: 731900.5, hours: 301, cost: 210690, margin: 521210.5 },
      { customer: 'Wayne Enterprises', revenue: 10000, hours: null, cost: null, margin: 10000 },
      { customer: 'Umbrella Health', revenue: null, hours: 268, cost: 190210, margin: null },
    ]);
  });

  it('does not guess when a short name starts two parties', () => {
    const r = mergeClients({ source: 'zoho', parties: [{ name: 'Acme Retail', revenue: 1 }, { name: 'Acme Foods', revenue: 2 }] }, salary([['Acme', 5, 100]]))!;
    expect(r.rows.find((x) => x.customer === 'Acme')!.revenue).toBeNull();
    expect(r.rows).toHaveLength(3);
  });
});
