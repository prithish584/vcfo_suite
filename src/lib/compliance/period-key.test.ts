import { describe, expect, it } from 'vitest';

import { generateComplianceInstances } from './generate-instances';
import {
  fyOfDate,
  fyPeriodKey,
  monthlyPeriodKey,
  parsePeriodKey,
  periodEndKey,
  periodKeyForInstance,
} from './period-key';

describe('period key builders', () => {
  it('writes the three shapes', () => {
    expect(monthlyPeriodKey('gst-gstr-3b', '2026-04')).toBe('gst-gstr-3b|m|2026-04');
    expect(monthlyPeriodKey('gst-gstr-3b', '2026-04-30')).toBe('gst-gstr-3b|m|2026-04');
    expect(periodEndKey('it-tds-24q', '2026-03-31')).toBe('it-tds-24q|p|2026-03-31');
    expect(fyPeriodKey('mca-dpt-3', '2026-27')).toBe('mca-dpt-3|fy|2026-27');
  });

  it('refuses malformed parts', () => {
    expect(() => monthlyPeriodKey('gst-gstr-3b', '2026-13')).toThrow();
    expect(() => periodEndKey('a|b', '2026-03-31')).toThrow();
    expect(() => fyPeriodKey('mca-dpt-3', '2026-28')).toThrow();
    expect(() => periodEndKey('it-itr', 'Mar 2026')).toThrow();
  });

  it('places a date in its Indian financial year', () => {
    expect(fyOfDate('2026-03-31')).toBe('2025-26');
    expect(fyOfDate('2026-04-01')).toBe('2026-27');
  });

  it('parses a key back, and rejects anything else', () => {
    expect(parsePeriodKey('gst-gstr-1|m|2026-06')).toEqual({ obligationId: 'gst-gstr-1', kind: 'm', value: '2026-06' });
    expect(parsePeriodKey('it-itr|p|2026-03-31')).toEqual({ obligationId: 'it-itr', kind: 'p', value: '2026-03-31' });
    expect(parsePeriodKey('mca-dpt-3|fy|2026-27')).toEqual({ obligationId: 'mca-dpt-3', kind: 'fy', value: '2026-27' });
    expect(parsePeriodKey('gst-gstr-1|m|Jun 2026')).toBeNull();
    expect(parsePeriodKey('gst-gstr-1|q|2026-06')).toBeNull();
    expect(parsePeriodKey('gst-gstr-1')).toBeNull();
  });
});

describe('periodKeyForInstance', () => {
  it('keys a monthly filing by its month, whatever its label says', () => {
    const row = { obligationId: 'gst-gstr-3b', dueDate: '2026-10-20', periodStart: '2026-09-01', periodEnd: '2026-09-30' };
    expect(periodKeyForInstance(row)).toBe('gst-gstr-3b|m|2026-09');
    expect(periodKeyForInstance({ ...row, periodLabel: 'Sept 2026' } as typeof row)).toBe('gst-gstr-3b|m|2026-09');
  });

  it('keys a quarterly or yearly filing by its period end', () => {
    expect(periodKeyForInstance({ obligationId: 'it-tds-24q', dueDate: '2026-05-31', periodStart: '2026-01-01', periodEnd: '2026-03-31' })).toBe(
      'it-tds-24q|p|2026-03-31',
    );
    expect(periodKeyForInstance({ obligationId: 'it-itr', dueDate: '2026-07-31', periodStart: '2025-04-01', periodEnd: '2026-03-31' })).toBe(
      'it-itr|p|2026-03-31',
    );
  });

  it('does not take a one-month first financial year for a monthly filing', () => {
    const row = { obligationId: 'it-itr', dueDate: '2026-07-31', periodStart: '2026-03-01', periodEnd: '2026-03-31' };
    expect(periodKeyForInstance(row)).toBe('it-itr|p|2026-03-31');
  });

  it('keys a filing with no period by the financial year of its due date', () => {
    expect(periodKeyForInstance({ obligationId: 'mca-dpt-3', dueDate: '2026-06-30', periodStart: null, periodEnd: null })).toBe('mca-dpt-3|fy|2026-27');
    expect(periodKeyForInstance({ obligationId: 'it-advance-tax-q4', dueDate: '2027-03-15' })).toBe('it-advance-tax-q4|fy|2026-27');
  });

  it('gives every generated filing of a year its own key', () => {
    const instances = generateComplianceInstances({
      engagementId: 'eng-1',
      entityLegalForm: 'company',
      ownerId: 'owner-1',
      asOfDate: new Date(2026, 11, 9),
      triggers: { incorporationDate: '2019-04-01', gstRegistrationDate: '2019-04-01', tanRegistrationDate: '2019-04-01', pfRegistrationDate: '2019-04-01' },
    });
    expect(instances.length).toBeGreaterThan(50);
    const keys = instances.map((i) => periodKeyForInstance(i));
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(parsePeriodKey(key)).not.toBeNull();
  });
});
