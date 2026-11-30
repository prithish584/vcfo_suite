import { describe, expect, it } from 'vitest';
import { buildMisEmail, misEmailSubject } from './email';
import type { MisSnapshot } from './model';

const snap = {
  orgName: 'Acme Services',
  month: '2026-04',
  statement: {
    revenue: 31260000, ebitda: 6250000, ebitdaPct: 0.2, cashClosing: 41000000, unallocatedOverheads: 1550000,
    lines: [
      { serviceLineId: 'bss', name: 'BSS', revenue: 23100000, ebitda: 3450000, ebitdaPct: 0.149 },
      { serviceLineId: 'ws', name: 'Workspace', revenue: 2640000, ebitda: -550000, ebitdaPct: -0.208 },
    ],
  },
  salary: { employees: 40, gross: 21000000, hours: 6000, billableHours: 4500, unallocated: 300000, byLine: {}, customers: [
    { customer: 'Client A', kind: 'customer', hours: 1240, cost: 1420000, byLine: {} },
    { customer: 'Acme-Internal', kind: 'internal', hours: 900, cost: 1500000, byLine: {} },
  ] },
  notes: [
    { category: 'cash', flag: 'info', text: 'Cash is comfortable.' },
    { category: 'margin', flag: 'needs_decision', text: 'Workspace lost <money>. Reprice or cut space.' },
  ],
} as unknown as MisSnapshot;

describe('misEmailSubject', () => {
  it('names the firm, the month and the EBITDA', () => {
    expect(misEmailSubject(snap)).toBe('Acme Services | MIS April 2026 | EBITDA ₹62.5 L');
  });
});

describe('buildMisEmail', () => {
  it('carries the KPIs, the service lines in lakhs with the unallocated OH and total, customers only, and notes with decisions first', () => {
    const e = buildMisEmail(snap, { senderName: 'SBC manager', message: 'Hi all,\n\nApril is below.' });
    expect(e.html).toContain('₹3.13 Cr');
    expect(e.html).toContain('Service lines (₹ lakh)');
    expect(e.text).toContain('Workspace  26.4  -5.5  -20.8%');
    expect(e.text).toContain('Corporate OH (not allocated)  –  -15.5');
    expect(e.text).toContain('Total  312.6  62.5  20.0%');
    expect(e.text).toContain('Client A ₹14.2 L');
    expect(e.text).not.toContain('Acme-Internal');
    expect(e.text.indexOf('Margin - needs your decision')).toBeLessThan(e.text.indexOf('Cash: Cash is comfortable.'));
    expect(e.html).toContain('Workspace lost &lt;money&gt;');
    expect(e.html).toContain('April is below.');
  });

  it('leaves out the parts that are switched off, and shows salary totals only when asked', () => {
    const off = buildMisEmail(snap, { senderName: 'X', parts: { lines: false, customers: false, notes: false } });
    expect(off.text).not.toContain('SERVICE LINES');
    expect(off.text).not.toContain('CFO NOTES');
    expect(off.text).not.toContain('SALARIES');
    const withSalary = buildMisEmail(snap, { senderName: 'X', parts: { salary: true } });
    expect(withSalary.text).toContain('Hours on customers: 4,500 of 6,000 h');
  });
});
