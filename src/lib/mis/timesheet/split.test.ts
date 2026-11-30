import { describe, expect, it } from 'vitest';
import type { TimesheetRow } from '../model';
import { splitRow, splitSalaries } from './split';

const row = (over: Partial<TimesheetRow> = {}): TimesheetRow => ({
  sourceRow: 2,
  rawCode: null,
  rawName: 'Asha Rao',
  gross: 120000,
  timesheetHours: 160,
  hours: { 'Client A': 80, 'Client B': 50, 'Client C': 20, 'Internal Co': 10 },
  ...over,
});
const asha = { id: 'e1', name: 'Asha Rao', serviceLineId: 'bss' };

describe('splitRow', () => {
  it('splits gross by hours with the sheet formula and keeps the fixed service line', () => {
    const s = splitRow(row(), asha);
    expect(s.costPerHour).toBe(750);
    expect(s.cost).toEqual({ 'Client A': 60000, 'Client B': 37500, 'Client C': 15000, 'Internal Co': 7500 });
    expect(s.unallocated).toBe(0);
    expect(s.serviceLineId).toBe('bss');
    expect(s.flags).toEqual([]);
  });

  it('rounds each cell to the paisa, as the sheet shows it', () => {
    const s = splitRow(row({ gross: 117017.33, timesheetHours: 144, hours: { A: 12, B: 24, C: 108 } }), asha);
    expect(s.cost.A).toBe(9751.44);
    expect(s.cost.B).toBe(19502.89);
    expect(Math.abs(s.unallocated)).toBeLessThan(0.05);
  });

  it('leaves hours not booked to any column unallocated, and flags the mismatch', () => {
    const s = splitRow(row({ gross: 135000, timesheetHours: 112, hours: {} }), asha);
    expect(s.unallocated).toBe(135000);
    expect(s.flags).toContain('hours_mismatch');
  });

  it('flags a blank gross and hours with no pay', () => {
    const s = splitRow(row({ gross: null }), asha);
    expect(s.costPerHour).toBeNull();
    expect(s.cost).toEqual({});
    expect(s.flags).toEqual(expect.arrayContaining(['no_gross', 'unpaid_hours']));
  });

  it('flags a copied timesheet and a cost spike against last month', () => {
    const copied = splitRow(row(), asha, { hours: { 'Client A': 80, 'Client B': 50, 'Client C': 20, 'Internal Co': 10 }, costPerHour: 700 });
    expect(copied.flags).toEqual(['copied_hours']);
    const spike = splitRow(row({ timesheetHours: 40, hours: { 'Client A': 40 } }), asha, { hours: { 'Client A': 152 }, costPerHour: 789 });
    expect(spike.costPerHour).toBe(3000);
    expect(spike.flags).toEqual(['cost_spike']);
  });

  it('flags a row with no master employee and keeps its raw name', () => {
    const s = splitRow(row({ rawName: 'New Joiner' }), null);
    expect(s).toMatchObject({ employeeId: null, name: 'New Joiner', serviceLineId: null });
    expect(s.flags).toContain('unmatched');
  });
});

describe('splitSalaries', () => {
  it('maps each row through the master and last month', () => {
    const out = splitSalaries(
      [row(), row({ sourceRow: 3, rawName: 'Stranger' })],
      (r) => (r.rawName === 'Asha Rao' ? asha : null),
      () => ({ hours: {}, costPerHour: 700 }),
    );
    expect(out.map((s) => [s.name, s.employeeId, s.flags])).toEqual([
      ['Asha Rao', 'e1', []],
      ['Stranger', null, ['unmatched']],
    ]);
  });
});
