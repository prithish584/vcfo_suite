import { describe, expect, it } from 'vitest';
import { NO_LINE, summariseSalaries, type ColumnSetup } from './customers';
import type { SalarySplit } from './model';

const split = (over: Partial<SalarySplit>): SalarySplit => ({
  rowId: null,
  kind: 'fte',
  edited: false,
  employeeId: 'e',
  name: 'X',
  serviceLineId: 'ta',
  gross: 0,
  timesheetHours: 0,
  bookedHours: 0,
  costPerHour: null,
  cost: {},
  unallocated: 0,
  flags: [],
  ...over,
});

const columns: ColumnSetup[] = [
  { name: 'Client K Site 1', kind: 'customer', customer: 'Client K' },
  { name: 'Client K Site 2', kind: 'customer', customer: 'Client K' },
  { name: 'Acme-Internal', kind: 'internal', customer: null },
  { name: 'Prospects', kind: 'presales', customer: null },
];

describe('summariseSalaries', () => {
  const splits = [
    split({ employeeId: 'a', serviceLineId: 'ta', gross: 1000, timesheetHours: 10, costPerHour: 100, cost: { 'Client K Site 1': 400, 'Client K Site 2': 300, 'Acme-Internal': 300 } }),
    split({ employeeId: 'b', serviceLineId: 'bss', gross: 500, timesheetHours: 10, costPerHour: 50, cost: { 'Client A': 250, Prospects: 100 }, unallocated: 150 }),
    split({ employeeId: null, serviceLineId: null, gross: 200, timesheetHours: 4, costPerHour: 50, cost: { 'Client A': 200 } }),
  ];

  it('groups two site columns into one customer and keeps internal and pre-sales apart', () => {
    const s = summariseSalaries(splits, columns);
    expect(s.customers.map((c) => [c.customer, c.kind, c.hours, c.cost])).toEqual([
      ['Client K', 'customer', 7, 700],
      ['Client A', 'customer', 9, 450],
      ['Acme-Internal', 'internal', 3, 300],
      ['Prospects', 'presales', 2, 100],
    ]);
  });

  it('splits each customer by service line, with an unassigned bucket', () => {
    const s = summariseSalaries(splits, columns);
    expect(s.customers.find((c) => c.customer === 'Client A')!.byLine).toEqual({ bss: 250, [NO_LINE]: 200 });
  });

  it('totals gross, hours, billable hours, unallocated and gross by line', () => {
    const s = summariseSalaries(splits, columns);
    expect(s).toMatchObject({ employees: 3, gross: 1700, hours: 24, billableHours: 16, unallocated: 150 });
    expect(s.byLine).toEqual({ ta: 1000, bss: 500, [NO_LINE]: 200 });
  });
});
