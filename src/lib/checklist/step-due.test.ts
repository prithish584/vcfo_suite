import { describe, expect, it } from 'vitest';

import { getItem } from '@/data/checklist';
import { stepDueDate } from './step-due';

const inc = new Date(2026, 0, 1, 12);
const ymd = (d: Date | null) => (d ? `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` : null);

describe('stepDueDate', () => {
  it('counts FC-GPR from incorporation until the allotment date is filled in', () => {
    expect(ymd(stepDueDate(getItem('post-7')!, inc, undefined))).toBe('2026-1-31');
  });

  it('counts FC-GPR 30 days from the allotment date once it is filled in', () => {
    const slice = { status: 'in-progress', responses: { fcgprAllotmentDate: '2026-02-10' } } as never;
    expect(ymd(stepDueDate(getItem('post-7')!, inc, slice))).toBe('2026-3-12');
  });

  it('leaves other steps on their own rule', () => {
    const slice = { status: 'in-progress', responses: { fcgprAllotmentDate: '2026-02-10' } } as never;
    expect(ymd(stepDueDate(getItem('post-10')!, inc, slice))).toBe('2026-1-31');
  });
});
