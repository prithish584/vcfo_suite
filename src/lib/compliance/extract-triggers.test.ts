import { describe, expect, it } from 'vitest';
import { complianceTriggersChanged } from '@/lib/compliance/extract-triggers';
import { engagementGeneratorInput } from '@/lib/compliance/engagement-generator-input';
import { generateComplianceInstances } from '@/lib/compliance/generate-instances';

/**
 * BUG-15: GST filings for months before the GST registration stayed on the calendar as overdue.
 * The generator starts GST from the registration date once it is known; the save that sets the
 * date must rebuild the calendar, so `complianceTriggersChanged` says when a save did.
 */
describe('complianceTriggersChanged', () => {
  it('is true when a registration date or the incorporation date is set or changes', () => {
    expect(complianceTriggersChanged({}, { 'reg-4': { status: 'in-progress', responses: { gstRegistrationDate: '2026-11-25' } } })).toBe(true);
    expect(
      complianceTriggersChanged(
        { 'pre-12': { status: 'completed', responses: { dateOfIncorporation: '2026-08-01' } } },
        { 'pre-12': { status: 'completed', responses: { dateOfIncorporation: '2026-08-02' } } },
      ),
    ).toBe(true);
  });

  it('is false for a save that leaves every date as it was', () => {
    const state = { 'reg-4': { status: 'in-progress', responses: { gstRegistrationDate: '2026-11-25', gstinNumber: '' } } };
    const next = { 'reg-4': { status: 'in-progress', responses: { gstRegistrationDate: '2026-11-25', gstinNumber: '29ABCDE1234F1Z5' } } };
    expect(complianceTriggersChanged(state, next)).toBe(false);
    expect(complianceTriggersChanged(null, undefined)).toBe(false);
  });
});

describe('GST periods and the registration date', () => {
  it('generates no GST period that ends before the registration date', () => {
    const input = engagementGeneratorInput({
      engagement: { id: 'kaveri', incorporationDate: '2026-08-01' },
      checklistState: { 'reg-4': { status: 'completed', responses: { gstRegistrationDate: '2026-11-25' } } },
      ownerId: 'owner',
      asOfDate: new Date('2026-12-12T00:00:00'),
    });
    const gst = generateComplianceInstances(input!).filter((row) => row.obligationId.startsWith('gst-'));
    expect(gst.length).toBeGreaterThan(0);
    for (const row of gst) {
      if (row.periodEnd) expect(row.periodEnd >= '2026-11-25').toBe(true);
    }
    expect(gst.some((row) => row.periodLabel === 'Oct 2026')).toBe(false);
  });
});
