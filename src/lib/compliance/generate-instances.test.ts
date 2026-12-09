import { describe, expect, it, vi } from 'vitest';

import { generateComplianceInstances, generationWindow } from '@/lib/compliance/generate-instances';

describe('generateComplianceInstances', () => {
  it('does not generate GST returns before GST registration date', () => {
    const instances = generateComplianceInstances({
      engagementId: 'e-test',
      entityLegalForm: 'company',
      ownerId: 'tm1',
      asOfDate: new Date('2027-06-01'),
      triggers: {
        incorporationDate: '2026-11-15',
        gstRegistrationDate: '2026-12-01',
        tanRegistrationDate: '2026-11-20',
      },
    });

    const gst = instances.filter((i) => i.obligationId.startsWith('gst-'));
    expect(gst.some((i) => i.dueDate.startsWith('2026-11'))).toBe(false);
    expect(gst.some((i) => i.periodLabel === 'Dec 2026')).toBe(true);
  });

  it('generates ROC filings after short FY end', () => {
    const instances = generateComplianceInstances({
      engagementId: 'e-test',
      entityLegalForm: 'company',
      ownerId: 'tm1',
      asOfDate: new Date('2027-12-31'),
      triggers: {
        incorporationDate: '2026-11-15',
      },
    });

    const aoc4 = instances.find((i) => i.obligationId === 'mca-aoc-4');
    expect(aoc4?.fyLabel).toContain('Short');
    expect(aoc4?.dueDate >= '2027-09-01').toBe(true);
  });
});

/**
 * Onboarding an existing client (M1): the track-from month, TDS returns without a TAN date and the
 * fixed month labels. Acme India tracks from April 2026; the dates below are a fixture, not its record.
 */
describe('generateComplianceInstances with a track-from month', () => {
  const asOfDate = new Date(2026, 11, 9);
  const acme = {
    engagementId: 'e-acme',
    entityLegalForm: 'company' as const,
    ownerId: 'tm1',
    asOfDate,
    assumeRegistered: true,
    triggers: {
      incorporationDate: '2021-08-17',
      gstRegistrationDate: '2021-10-01',
      pfRegistrationDate: '2022-01-01',
    },
  };
  const find = (rows: ReturnType<typeof generateComplianceInstances>, obligationId: string, label: string) =>
    rows.find((i) => i.obligationId === obligationId && i.periodLabel === label);

  it('starts Acme at the April 2026 periods and the filings due from 1 May 2026', () => {
    const rows = generateComplianceInstances({ ...acme, trackFrom: '2026-04-01' });

    // April periods are in; March periods (due in April) are out.
    expect(find(rows, 'gst-gstr-3b', 'Apr 2026')?.dueDate).toBe('2026-05-20');
    expect(find(rows, 'it-tds-payment', 'Apr 2026')?.dueDate).toBe('2026-05-07');
    expect(find(rows, 'labour-pf-payment', 'Apr 2026')).toBeDefined();
    expect(find(rows, 'gst-gstr-3b', 'Mar 2026')).toBeUndefined();
    expect(find(rows, 'it-tds-payment', 'Mar 2026')).toBeUndefined();

    // The Q4 TDS return due 31 May is in; MSME-1 due 30 April and advance tax Q4 due 15 March are out.
    expect(rows.some((i) => i.obligationId === 'it-tds-return-q4' && i.dueDate === '2026-05-31')).toBe(true);
    expect(rows.some((i) => i.obligationId === 'mca-msme-1-oct' && i.dueDate === '2026-04-30')).toBe(false);
    expect(rows.some((i) => i.obligationId === 'it-advance-tax-q4' && i.dueDate === '2026-03-15')).toBe(false);
    expect(rows.some((i) => i.obligationId === 'it-advance-tax-q4' && i.dueDate === '2027-03-15')).toBe(true);

    // Nothing falls due before May 2026, so December 2025 to March 2026 never show as overdue.
    expect(rows.every((i) => i.dueDate >= '2026-05-01')).toBe(true);
  });

  it('reads any day of the track-from month as the whole month', () => {
    const byDay = generateComplianceInstances({ ...acme, trackFrom: '2026-04-15' });
    const byMonth = generateComplianceInstances({ ...acme, trackFrom: '2026-04' });
    const first = generateComplianceInstances({ ...acme, trackFrom: '2026-04-01' });
    expect(byDay.map((i) => i.id)).toEqual(first.map((i) => i.id));
    expect(byMonth.map((i) => i.id)).toEqual(first.map((i) => i.id));
  });

  it('keeps the 12-month look-back when no track-from month is set', () => {
    const rows = generateComplianceInstances(acme);
    expect(find(rows, 'gst-gstr-3b', 'Mar 2026')).toBeDefined();
    expect(find(rows, 'gst-gstr-3b', 'Nov 2025')?.dueDate).toBe('2025-12-20');
    expect(find(rows, 'gst-gstr-3b', 'Oct 2025')).toBeUndefined();
    expect(rows.every((i) => i.dueDate >= '2025-12-01')).toBe(true);
    // A null or malformed track-from month is the same as none.
    expect(generateComplianceInstances({ ...acme, trackFrom: null }).map((i) => i.id)).toEqual(rows.map((i) => i.id));
    expect(generateComplianceInstances({ ...acme, trackFrom: 'soon' }).map((i) => i.id)).toEqual(rows.map((i) => i.id));
  });

  it('honours a track-from month older than the 12-month look-back', () => {
    const rows = generateComplianceInstances({ ...acme, trackFrom: '2025-04-01' });
    expect(find(rows, 'gst-gstr-3b', 'Apr 2025')?.dueDate).toBe('2025-05-20');
    expect(find(rows, 'gst-gstr-3b', 'Mar 2025')).toBeUndefined();
    expect(rows.some((i) => i.obligationId === 'it-tds-return-q4' && i.dueDate === '2025-05-31')).toBe(true);
    expect(rows.every((i) => i.dueDate >= '2025-05-01')).toBe(true);
  });

  it('generates the TDS quarterly returns without a TAN date when registrations are assumed', () => {
    const triggers = { incorporationDate: '2024-01-10' };
    const base = { engagementId: 'e-tan', entityLegalForm: 'company' as const, ownerId: 'tm1', asOfDate, triggers };

    const assumed = generateComplianceInstances({ ...base, assumeRegistered: true });
    for (const q of ['it-tds-return-q1', 'it-tds-return-q2', 'it-tds-return-q3', 'it-tds-return-q4']) {
      expect(assumed.some((i) => i.obligationId === q)).toBe(true);
    }
    expect(assumed.some((i) => i.obligationId === 'it-tds-return-q2' && i.dueDate === '2026-10-31')).toBe(true);

    // Without the assumption a TDS return still waits for its TAN date.
    const strict = generateComplianceInstances(base);
    expect(strict.some((i) => i.obligationId.startsWith('it-tds-return'))).toBe(false);
    const withTan = generateComplianceInstances({ ...base, triggers: { ...triggers, tanRegistrationDate: '2024-02-01' } });
    expect(withTan.some((i) => i.obligationId === 'it-tds-return-q2')).toBe(true);
  });

  it('labels September "Sept" from the fixed table, whatever the locale prints', () => {
    const rows = generateComplianceInstances({ ...acme, trackFrom: '2026-04-01' });
    expect(rows.find((i) => i.obligationId === 'gst-gstr-3b' && i.periodStart === '2026-09-01')?.periodLabel).toBe('Sept 2026');

    const spy = vi.spyOn(Date.prototype, 'toLocaleDateString').mockReturnValue('Sep 2026');
    try {
      const again = generateComplianceInstances({ ...acme, trackFrom: '2026-04-01' });
      expect(again.find((i) => i.obligationId === 'gst-gstr-3b' && i.periodStart === '2026-09-01')?.periodLabel).toBe('Sept 2026');
      expect(again.map((i) => i.id)).toEqual(rows.map((i) => i.id));
    } finally {
      spy.mockRestore();
    }
  });
});

describe('generationWindow', () => {
  const asOfDate = new Date(2026, 11, 9);

  it('reconciles from the look-back floor, or from an older track-from month', () => {
    expect(generationWindow({ asOfDate })).toEqual({
      trackFrom: null,
      lookBackStart: '2025-12-01',
      horizonEnd: '2028-12-09',
      reconcileFrom: '2025-12-01',
    });
    // A later track-from month still lets reconcile clear the periods the look-back generated.
    expect(generationWindow({ asOfDate, trackFrom: '2026-04-01' })).toMatchObject({ trackFrom: '2026-04-01', reconcileFrom: '2025-12-01' });
    expect(generationWindow({ asOfDate, trackFrom: '2025-04-20' })).toMatchObject({ trackFrom: '2025-04-01', reconcileFrom: '2025-04-01' });
  });
});

/**
 * The compliance profile and the opt-in catalogue (client onboarding M2). The Acme-like fixture
 * tracks from April 2026; the dates are a fixture, not its record.
 */
describe('generateComplianceInstances with a compliance profile', () => {
  const asOfDate = new Date(2026, 11, 9);
  const base = {
    engagementId: 'e-acme',
    entityLegalForm: 'company' as const,
    ownerId: 'tm1',
    asOfDate,
    assumeRegistered: true,
    trackFrom: '2026-04-01',
    triggers: { incorporationDate: '2021-08-17', gstRegistrationDate: '2021-10-01', ptRegistrationDate: '2022-03-01' },
  };
  const of = (rows: ReturnType<typeof generateComplianceInstances>, obligationId: string) => rows.filter((i) => i.obligationId === obligationId);

  it('does not generate an opt-in obligation without an include row', () => {
    const rows = generateComplianceInstances(base);
    for (const id of ['stpi-softex', 'stpi-mpr', 'pt-monthly', 'payroll-nps', 'it-tds-24q', 'mca-pas-6', 'it-sft', 'posh-annual']) {
      expect(of(rows, id), id).toEqual([]);
    }
    // An empty profile is the same as none.
    expect(generateComplianceInstances({ ...base, profile: [] }).map((i) => i.id)).toEqual(rows.map((i) => i.id));
  });

  it('generates it with an include row and skips an obligation with an exclude row', () => {
    const rows = generateComplianceInstances({
      ...base,
      profile: [
        { obligationId: 'pt-monthly', mode: 'include' },
        { obligationId: 'gst-gstr-1', mode: 'exclude' },
      ],
    });
    expect(of(rows, 'pt-monthly').find((i) => i.periodLabel === 'Apr 2026')?.dueDate).toBe('2026-05-10');
    expect(of(rows, 'gst-gstr-1')).toEqual([]);
    expect(of(rows, 'gst-gstr-3b').length).toBeGreaterThan(0);
  });

  it('uses the profile due day for professional tax, and the month end when the month is shorter', () => {
    const rows = generateComplianceInstances({ ...base, profile: [{ obligationId: 'pt-monthly', mode: 'include', params: { dueDay: 31 } }] });
    expect(of(rows, 'pt-monthly').find((i) => i.periodLabel === 'Jan 2027')?.dueDate).toBe('2027-02-28');
    expect(of(rows, 'pt-monthly').find((i) => i.periodLabel === 'Apr 2026')?.dueDate).toBe('2026-05-31');
  });

  it('waits for the PT registration date unless registrations are assumed', () => {
    const strict = { ...base, assumeRegistered: false, triggers: { incorporationDate: '2021-08-17' } };
    expect(of(generateComplianceInstances({ ...strict, profile: [{ obligationId: 'pt-monthly', mode: 'include' }] }), 'pt-monthly')).toEqual([]);
  });

  it('replaces the general TDS return with the separate quarterly returns', () => {
    const rows = generateComplianceInstances({
      ...base,
      profile: [
        { obligationId: 'it-tds-24q', mode: 'include' },
        { obligationId: 'it-tds-26q', mode: 'include' },
      ],
    });
    expect(rows.some((i) => i.obligationId.startsWith('it-tds-return-'))).toBe(false);
    expect(of(rows, 'it-tds-24q').map((i) => [i.periodLabel, i.periodStart, i.periodEnd, i.dueDate])).toEqual([
      ['Q4 FY 2025-26', '2026-01-01', '2026-03-31', '2026-05-31'],
      ['Q1 FY 2026-27', '2026-04-01', '2026-06-30', '2026-07-31'],
      ['Q2 FY 2026-27', '2026-07-01', '2026-09-30', '2026-10-31'],
      ['Q3 FY 2026-27', '2026-10-01', '2026-12-31', '2027-01-31'],
      ['Q4 FY 2026-27', '2027-01-01', '2027-03-31', '2027-05-31'],
      ['Q1 FY 2027-28', '2027-04-01', '2027-06-30', '2027-07-31'],
      ['Q2 FY 2027-28', '2027-07-01', '2027-09-30', '2027-10-31'],
      ['Q3 FY 2027-28', '2027-10-01', '2027-12-31', '2028-01-31'],
      ['Q4 FY 2027-28', '2028-01-01', '2028-03-31', '2028-05-31'],
      ['Q1 FY 2028-29', '2028-04-01', '2028-06-30', '2028-07-31'],
      ['Q2 FY 2028-29', '2028-07-01', '2028-09-30', '2028-10-31'],
    ]);
    expect(of(rows, 'it-tds-26q')[0]).toMatchObject({ fyLabel: 'FY 2025-26', frequency: 'quarterly' });
  });

  it('keeps the general returns due before params.from and starts the new return from it', () => {
    const rows = generateComplianceInstances({
      ...base,
      profile: [{ obligationId: 'it-tds-26q', mode: 'include', params: { from: '2026-11-01' } }],
    });
    const general = rows.filter((i) => i.obligationId.startsWith('it-tds-return-')).map((i) => i.dueDate);
    expect(general).toEqual(['2026-05-31', '2026-07-31', '2026-10-31']);
    expect(of(rows, 'it-tds-26q')[0]).toMatchObject({ periodLabel: 'Q3 FY 2026-27', dueDate: '2027-01-31' });
  });

  it('dates the TCS statement and the Form 16A certificates by their own quarters', () => {
    const rows = generateComplianceInstances({
      ...base,
      profile: [
        { obligationId: 'it-tcs-27eq', mode: 'include' },
        { obligationId: 'it-tds-cert-16a', mode: 'include' },
      ],
    });
    expect(of(rows, 'it-tcs-27eq').slice(0, 2).map((i) => [i.periodLabel, i.dueDate])).toEqual([
      ['Q4 FY 2025-26', '2026-05-15'],
      ['Q1 FY 2026-27', '2026-07-15'],
    ]);
    expect(of(rows, 'it-tds-cert-16a').slice(0, 4).map((i) => [i.periodLabel, i.dueDate])).toEqual([
      ['Q4 FY 2025-26', '2026-06-15'],
      ['Q1 FY 2026-27', '2026-08-15'],
      ['Q2 FY 2026-27', '2026-11-15'],
      ['Q3 FY 2026-27', '2027-02-15'],
    ]);
  });

  it('dates the Softex form 30 days after the month ends, so February is due on 30 March', () => {
    const rows = of(generateComplianceInstances({ ...base, profile: [{ obligationId: 'stpi-softex', mode: 'include' }] }), 'stpi-softex');
    expect(rows[0]).toMatchObject({ periodLabel: 'Apr 2026', periodStart: '2026-04-01', periodEnd: '2026-04-30', dueDate: '2026-05-30' });
    expect(rows.find((i) => i.periodLabel === 'Jan 2027')?.dueDate).toBe('2027-03-02');
    expect(rows.find((i) => i.periodLabel === 'Feb 2027')?.dueDate).toBe('2027-03-30');
    expect(rows.find((i) => i.periodLabel === 'Feb 2028')?.dueDate).toBe('2028-03-30');
    expect(rows.some((i) => i.periodLabel === 'Mar 2026')).toBe(false);
  });

  it('dates the labour registers at the end of the next month, February included', () => {
    const rows = of(generateComplianceInstances({ ...base, profile: [{ obligationId: 'labour-registers', mode: 'include' }] }), 'labour-registers');
    expect(rows.find((i) => i.periodLabel === 'Jan 2027')?.dueDate).toBe('2027-02-28');
    expect(rows.find((i) => i.periodLabel === 'Feb 2027')?.dueDate).toBe('2027-03-31');
    expect(rows.find((i) => i.periodLabel === 'Apr 2026')?.dueDate).toBe('2026-05-31');
  });

  it('dates PAS-6 60 days after each half of the financial year', () => {
    const rows = of(generateComplianceInstances({ ...base, profile: [{ obligationId: 'mca-pas-6', mode: 'include' }] }), 'mca-pas-6');
    expect(rows.slice(0, 3).map((i) => [i.periodLabel, i.periodStart, i.periodEnd, i.dueDate])).toEqual([
      ['H2 FY 2025-26', '2025-10-01', '2026-03-31', '2026-05-30'],
      ['H1 FY 2026-27', '2026-04-01', '2026-09-30', '2026-11-29'],
      ['H2 FY 2026-27', '2026-10-01', '2027-03-31', '2027-05-30'],
    ]);
  });

  it('dates the annual opt-in filings after each financial year or on their calendar day', () => {
    const rows = generateComplianceInstances({
      ...base,
      profile: ['it-sft', 'it-tp-3ceb', 'it-tp-3ceaa', 'it-tax-audit', 'gst-gstr-9c', 'dgft-iec-update', 'posh-annual'].map((obligationId) => ({
        obligationId,
        mode: 'include' as const,
      })),
    });
    const first = (id: string) => of(rows, id)[0]?.dueDate;
    expect(first('it-sft')).toBe('2026-05-31');
    expect(first('it-tp-3ceb')).toBe('2026-10-31');
    expect(first('it-tp-3ceaa')).toBe('2026-11-30');
    expect(first('it-tax-audit')).toBe('2026-09-30');
    expect(first('gst-gstr-9c')).toBe('2026-12-31');
    expect(first('dgft-iec-update')).toBe('2026-06-30');
    expect(first('posh-annual')).toBe('2027-01-31');
  });

  it('starts a quarterly return in the quarter of its registration date', () => {
    const rows = generateComplianceInstances({
      engagementId: 'e-tan',
      entityLegalForm: 'company',
      ownerId: 'tm1',
      asOfDate,
      triggers: { incorporationDate: '2026-05-10', tanRegistrationDate: '2026-08-20' },
      profile: [{ obligationId: 'it-tds-24q', mode: 'include' }],
    });
    expect(of(rows, 'it-tds-24q')[0]).toMatchObject({ periodLabel: 'Q2 FY 2026-27', periodStart: '2026-07-01', dueDate: '2026-10-31' });
  });
});
