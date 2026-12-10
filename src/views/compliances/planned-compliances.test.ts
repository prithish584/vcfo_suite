import { describe, expect, it } from 'vitest';
import type { Engagement } from '@/data/engagements';
import { plannedCompliances } from './planned-compliances';

const base = {
  id: 'eng-1',
  companyName: 'Acme India Private Limited',
  stage: 'Pre-Incorporation',
  internId: 'lead-1',
} as unknown as Engagement;

describe('plannedCompliances', () => {
  it('lists each statutory filing once, dated from the expected COI date, soonest first', () => {
    const plan = plannedCompliances({ ...base, expectedCoiOn: '2027-01-15' } as Engagement, {}, '2026-12-11');
    expect(plan.coiOn).toBe('2027-01-15');
    expect(plan.rows.length).toBeGreaterThan(0);
    const names = plan.rows.map((r) => r.filing);
    expect(new Set(names).size).toBe(names.length);
    const dues = plan.rows.map((r) => r.firstDue ?? '');
    expect([...dues].sort()).toEqual(dues);
    expect(dues.every((d) => d >= '2027-01-15')).toBe(true);
  });

  it('still lists the filings without an expected COI date, with no due dates', () => {
    const plan = plannedCompliances(base, {}, '2026-12-11');
    expect(plan.coiOn).toBeNull();
    expect(plan.rows.length).toBeGreaterThan(0);
    expect(plan.rows.every((r) => r.firstDue === null)).toBe(true);
  });

  it('does not change the engagement it is given', () => {
    const engagement = { ...base } as Engagement;
    plannedCompliances(engagement, {}, '2026-12-11');
    expect(engagement.expectedCoiOn).toBeUndefined();
  });
});
