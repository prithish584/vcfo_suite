import { describe, expect, it } from 'vitest';
import { EVIDENCE_FAMILY_RULES } from '@/data/evidence-folder-map';
import { parsePeriodKey } from '@/lib/compliance/period-key';
import { periodShapeFor } from '@/lib/onboarding/tracker/resolve';
import { classifyEvidence, evidenceKindOf, familyRuleFor, periodHints } from './classify';

/** Made-up paths in the firm's folder layout; the GSTIN is a dummy, not a client's. */
const FY = '5. FY 2026-27';
const GSTIN = '29ABCDE1234F1Z5';
const from = { trackFrom: '2026-04-01' };
const classify = (path: string, options = from) => classifyEvidence({ path }, options);

describe('classifyEvidence: monthly filings', () => {
  it('reads a GSTR-3B return from its portal name', () => {
    expect(classify(`GST/GSTR 3B/${FY}/1.April/GSTR3B_${GSTIN}_042026.pdf`)).toEqual({
      family: 'gst-gstr-3b',
      obligationId: 'gst-gstr-3b',
      periodKey: 'gst-gstr-3b|m|2026-04',
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      kind: 'return',
      copy: true,
      beforeTrackFrom: false,
      notes: [],
    });
  });

  it('puts a GST payment challan with the GSTR-3B of its month', () => {
    const result = classify(`GST/GSTR 3B/${FY}/1.April/PMT-06 Challan.pdf`);
    expect(result).toMatchObject({ family: 'gst-pmt-06', obligationId: 'gst-gstr-3b', periodKey: 'gst-gstr-3b|m|2026-04', kind: 'challan' });
  });

  it('lets the file name win over the folder', () => {
    expect(classify(`GST/GSTR 1/${FY}/2.May/GSTR1_${GSTIN}_052026.json`).periodKey).toBe('gst-gstr-1|m|2026-05');
    expect(classify(`GST/GSTR 1/${FY}/2.May/GSTR3B_${GSTIN}_052026.pdf`).obligationId).toBe('gst-gstr-3b');
  });

  it('takes the month from the folder, not from a payment date in the name', () => {
    const result = classify(`TDS & TCS/${FY}/1.April/ITNS 281 Challan 07-05-2026.pdf`);
    expect(result).toMatchObject({ obligationId: 'it-tds-payment', periodKey: 'it-tds-payment|m|2026-04', kind: 'challan' });
  });

  it('gives January the next calendar year inside the financial year', () => {
    expect(classify(`PF/${FY}/10.January/ECR.txt`)).toMatchObject({ obligationId: 'labour-pf-payment', periodKey: 'labour-pf-payment|m|2027-01', kind: 'return' });
  });

  it('maps the payroll and STPI families to the planned obligations', () => {
    expect(classify(`Professional Tax/${FY}/2.May/PT Challan.pdf`)).toMatchObject({ obligationId: 'pt-monthly', periodKey: 'pt-monthly|m|2026-05', kind: 'challan' });
    expect(classify(`NPS/${FY}/1.April/Contribution statement.pdf`)).toMatchObject({ obligationId: 'payroll-nps', periodKey: 'payroll-nps|m|2026-04', kind: 'other' });
    expect(classify(`STPI/Softex/${FY}/1.April/Softex form April 2026.pdf`)).toMatchObject({ obligationId: 'stpi-softex', periodKey: 'stpi-softex|m|2026-04', kind: 'return' });
    expect(classify(`STPI/${FY}/1.April/MPR April.pdf`)).toMatchObject({ obligationId: 'stpi-mpr', periodKey: 'stpi-mpr|m|2026-04' });
  });

  it('reads the month from the file name when no folder gives one, and says so', () => {
    const result = classify(`PF/${FY}/ECR May 2026.txt`);
    expect(result.periodKey).toBe('labour-pf-payment|m|2026-05');
    expect(result.notes).toContain('The month was read from the file name; check it.');
  });

  it('marks a month before the track-from month', () => {
    const result = classify(`GST/GSTR 3B/${FY}/1.April/GSTR3B_${GSTIN}_042026.pdf`, { trackFrom: '2026-06' });
    expect(result.beforeTrackFrom).toBe(true);
    expect(result.notes).toContain('The month is before the track-from month, so the calendar has no row for it.');
  });
});

describe('classifyEvidence: quarterly, half-yearly and yearly filings', () => {
  it('reads a named quarter against the month folder it was filed in', () => {
    // A Q4 return filed in April belongs to the financial year before.
    expect(classify(`TDS & TCS/${FY}/1.April/24Q Q4 ack.pdf`)).toMatchObject({
      obligationId: 'it-tds-24q',
      periodKey: 'it-tds-24q|p|2026-03-31',
      periodStart: '2026-01-01',
      kind: 'acknowledgement',
      beforeTrackFrom: false,
    });
    expect(classify(`TDS & TCS/${FY}/Q1/26Q.pdf`).periodKey).toBe('it-tds-26q|p|2026-06-30');
    expect(classify(`TDS & TCS/24Q/24Q Q2 FY 2026-27 Form 27A.pdf`)).toMatchObject({ periodKey: 'it-tds-24q|p|2026-09-30', kind: 'acknowledgement' });
  });

  it('takes the quarter that ended by the month folder when none is named, and asks to check it', () => {
    const result = classify(`TDS & TCS/${FY}/4.July/26Q acknowledgement.pdf`);
    expect(result.periodKey).toBe('it-tds-26q|p|2026-06-30');
    expect(result.notes).toContain('The quarter was taken from the month folder; check it.');
  });

  it('narrows advance tax to the quarter it is paid in', () => {
    expect(classify(`Income Tax/Advance Tax/${FY}/3.June/Advance tax challan.pdf`)).toMatchObject({
      family: 'it-advance-tax',
      obligationId: 'it-advance-tax-q1',
      periodKey: 'it-advance-tax-q1|fy|2026-27',
      kind: 'challan',
    });
    expect(classify(`Income Tax/Advance Tax/${FY}/12.March/ITNS 280.pdf`)).toMatchObject({
      obligationId: 'it-advance-tax-q4',
      periodKey: 'it-advance-tax-q4|fy|2026-27',
    });
    // A named quarter wins over the month it was paid in.
    expect(classify(`Income Tax/Advance Tax/${FY}/7.October/Advance tax Q2 challan.pdf`).obligationId).toBe('it-advance-tax-q2');
  });

  it('narrows MSME-1 by the half-year and keys it by the year of its due date', () => {
    expect(classify(`MSME/${FY}/MSME-1 H1.pdf`)).toMatchObject({ obligationId: 'mca-msme-1-apr', periodKey: 'mca-msme-1-apr|fy|2026-27' });
    // October to March is due on 30 April of the next financial year.
    expect(classify(`MSME/${FY}/MSME-1 H2.pdf`)).toMatchObject({ obligationId: 'mca-msme-1-oct', periodKey: 'mca-msme-1-oct|fy|2027-28' });
  });

  it('keys a half-yearly PAS-6 by the half-year end', () => {
    expect(classify(`PAS-6/${FY}/PAS-6 H1.pdf`)).toMatchObject({ obligationId: 'mca-pas-6', periodKey: 'mca-pas-6|p|2026-09-30', kind: 'return' });
  });

  it('keys a yearly return by the financial year its name gives', () => {
    expect(classify(`GST/GSTR 9/GSTR-9 FY 2025-26.pdf`)).toMatchObject({ obligationId: 'gst-gstr-9', periodKey: 'gst-gstr-9|p|2026-03-31', notes: [] });
    const fromFolder = classify(`GST/GSTR 9/${FY}/GSTR-9.pdf`);
    expect(fromFolder.periodKey).toBe('gst-gstr-9|p|2027-03-31');
    expect(fromFolder.notes[0]).toMatch(/year folder/);
  });
});

describe('classifyEvidence: what is not a filing proof', () => {
  it('lists workings without copying them', () => {
    const result = classify(`GST/GST as per Books/${FY}/1.April/GST as per Books April.xlsx`);
    expect(result).toMatchObject({ kind: 'working', copy: false, obligationId: null });
    expect(result.notes[0]).toBe('A working: it is listed for the review and not copied into the app.');
    expect(classify(`TDS & TCS/${FY}/1.April/TDS computation.pdf`)).toMatchObject({ kind: 'working', copy: false, obligationId: 'it-tds-payment' });
    expect(classify(`PF/${FY}/1.April/PF summary.xlsx`)).toMatchObject({ kind: 'working', copy: false });
  });

  it('says when no rule knows the file', () => {
    const result = classify(`Misc/${FY}/1.April/scan 0012.pdf`);
    expect(result).toMatchObject({ family: null, obligationId: null, periodKey: null, kind: 'other', copy: true });
    expect(result.notes).toEqual(['No rule says which filing this file is for. Add a rule to the evidence folder map.']);
  });

  it('keeps the reason of a folder that holds no calendar filing', () => {
    const result = classify(`ESIC/${FY}/1.April/ESI challan.pdf`);
    expect(result).toMatchObject({ family: 'labour-esi-monthly', obligationId: null, kind: 'challan' });
    expect(result.notes).toEqual(['Monthly ESI has no calendar row yet; only the half-yearly ESI return does.']);
  });

  it('says when no period can be found', () => {
    const result = classify('PF/ECR.txt');
    expect(result).toMatchObject({ obligationId: 'labour-pf-payment', periodKey: null });
    expect(result.notes).toContain('No period found in the folder or file name.');
  });
});

describe('classifyEvidence: payroll files outside the calendar', () => {
  it('files an NPS proof with its filing and also in the vault', () => {
    const result = classify(`NPS/${FY}/1.April/NPS challan.pdf`);
    expect(result).toMatchObject({ obligationId: 'payroll-nps', periodKey: 'payroll-nps|m|2026-04', kind: 'challan', copy: true });
    expect(result.routes).toEqual([{ to: 'vault', category: 'NPS' }]);
  });

  it('sends PF and PT workings to the vault, and leaves their proofs to the filing alone', () => {
    expect(classify(`PF/${FY}/1.April/PF summary.xlsx`).routes).toEqual([{ to: 'vault', category: 'Payroll workings' }]);
    expect(classify(`Professional Tax/${FY}/1.April/PT computation.pdf`).routes).toEqual([{ to: 'vault', category: 'Payroll workings' }]);
    expect(classify(`PF/${FY}/1.April/PF challan.pdf`).routes).toBeUndefined();
    expect(classify(`TDS & TCS/${FY}/1.April/TDS computation.pdf`).routes).toBeUndefined();
  });

  it('sends an Excel or CSV paysheet to the labour registers of its month, and any other paysheet to the vault', () => {
    const sheet = classify(`Payroll/Paysheet/${FY}/1.April/Paysheet April.xlsx`);
    expect(sheet).toMatchObject({ family: 'payroll-paysheet', obligationId: null });
    expect(sheet.routes).toEqual([{ to: 'registers', month: '2026-04' }]);
    expect(classify(`Payroll/${FY}/5.August/Salary register.csv`).routes).toEqual([{ to: 'registers', month: '2026-08' }]);
    expect(classify(`Payroll/Paysheet/${FY}/1.April/Paysheet April.pdf`).routes).toEqual([{ to: 'vault', category: 'Paysheets' }]);
    expect(classify(`Payroll/Paysheet/${FY}/1.April/Paysheet April.xls`).routes).toEqual([{ to: 'vault', category: 'Paysheets' }]);
  });

  it('sends insurance to the vault, and keeps monthly ESI as it was', () => {
    expect(classify('Insurance/GMC policy.pdf')).toMatchObject({ family: 'payroll-insurance', obligationId: null, routes: [{ to: 'vault', category: 'Insurance' }] });
    expect(classify(`ESIC/${FY}/1.April/Employees State Insurance challan.pdf`)).toMatchObject({ family: 'labour-esi-monthly' });
  });
});

describe('the pieces', () => {
  it('reads period hints from folders and the name', () => {
    expect(periodHints(`GST/GSTR 3B/${FY}/1.April/x.pdf`)).toEqual({ fyStart: 2026, month: '2026-04', monthSource: 'folder', quarter: null, half: null, fyFromName: false });
    expect(periodHints(`GST/GSTR 3B/${FY}/1.April/GSTR3B_${GSTIN}_052026.pdf`)).toMatchObject({ month: '2026-05', monthSource: 'portal_name' });
  });

  it('decides the kind from the name before the folder', () => {
    expect(evidenceKindOf('TDS & TCS/Challans/Form 27A.pdf')).toBe('acknowledgement');
    expect(evidenceKindOf('TDS & TCS/Challans/scan.pdf')).toBe('challan');
    expect(evidenceKindOf('GST/Returns/scan.pdf')).toBe('return');
    expect(evidenceKindOf('GST/scan.pdf')).toBe('other');
  });

  it('matches folder-only rules on folders only', () => {
    expect(familyRuleFor('GST/scan.pdf')?.id).toBe('gst-other');
    expect(familyRuleFor('Misc/GST notes.pdf')).toBeNull();
  });

  it('accepts a path and a separate file name', () => {
    expect(classifyEvidence({ path: `PF/${FY}/1.April`, name: 'ECR.txt' }, from).periodKey).toBe('labour-pf-payment|m|2026-04');
  });

  it('builds keys the period-key module can read back', () => {
    const key = classify(`TDS & TCS/${FY}/1.April/24Q Q4 ack.pdf`).periodKey!;
    expect(parsePeriodKey(key)).toEqual({ obligationId: 'it-tds-24q', kind: 'p', value: '2026-03-31' });
  });
});

describe('the evidence folder map', () => {
  it('gives every obligation a period shape the calendar knows', () => {
    for (const rule of EVIDENCE_FAMILY_RULES) {
      if (!rule.target || !('obligationId' in rule.target)) continue;
      expect(periodShapeFor(rule.target.obligationId), rule.id).not.toBeNull();
    }
  });

  it('has unique rule ids', () => {
    const ids = EVIDENCE_FAMILY_RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
