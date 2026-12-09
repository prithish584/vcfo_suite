import { describe, expect, it } from 'vitest';

import { ACTIVITY_SEED } from '@/data/compliance-activities';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import { ACTIVITY, ADVANCE_TAX_FAMILY, DEFAULT_ALIAS_RULES, MSME_FAMILY, aliasKeysOf, createAliasLookup, lookupAlias, normaliseAliasKey } from './aliases';
import { PLANNED_OBLIGATION_SHAPES } from './resolve';
import type { AliasMatch } from './types';

const target = (m: AliasMatch) =>
  m.kind === 'obligation' ? m.obligationId : m.kind === 'activity' ? `activity:${m.activityKey}` : m.kind === 'ignore' ? 'ignore' : 'none';

describe('normaliseAliasKey', () => {
  it('ignores case, spaces and punctuation', () => {
    expect(normaliseAliasKey(' GSTR 3B')).toBe('gstr3b');
    expect(normaliseAliasKey('GSTR-3B')).toBe('gstr3b');
    expect(normaliseAliasKey('TDS Filing - Form 24Q_Q4')).toBe('tdsfilingform24qq4');
    expect(normaliseAliasKey('S&E Renewal')).toBe('sanderenewal');
    expect(normaliseAliasKey(null)).toBe('');
    expect(aliasKeysOf('Direct Tax ', 'TDS Payment')).toEqual({ actKey: 'directtax', formKey: 'tdspayment' });
  });
});

describe('default aliases', () => {
  it.each([
    ['GST', 'GSTR 1', 'gst-gstr-1'],
    ['GST', ' GSTR 3B', 'gst-gstr-3b'],
    ['GST Annual Return', 'GSTR-9', 'gst-gstr-9'],
    ['GST Annual Reconciliation Statement', 'GSTR 9C', 'gst-gstr-9c'],
    ['GSTR 9,9C', '', 'gst-gstr-9'],
    ['GST LUT', 'GSTR RFD 11', `activity:${ACTIVITY.lutRenewal}`],
    ['Direct Tax', 'TDS Payment', 'it-tds-payment'],
    ['Direct Tax', 'TCS Payment', 'it-tds-payment'],
    ['Direct Tax', 'TDS Filing - Form 24Q_Q4', 'it-tds-24q'],
    ['Direct Tax', 'TDS Filing - Form 26Q_Q1', 'it-tds-26q'],
    ['Direct Tax', 'TDS Filing - Form 27Q_Q2', 'it-tds-27q'],
    ['Direct Tax', 'TCS Filing - Form 27EQ_Q3', 'it-tcs-27eq'],
    ['Direct Tax - TDS Return Filing - Q2', 'Form 24Q', 'it-tds-24q'],
    ['Direct Tax', 'TDS Return-Form 140', 'it-tds-26q'],
    ['Issuance of TDS certificates', 'Form-131', 'it-tds-cert-16a'],
    ['Issue of TDS Certificate to Vendor', 'Form 16A', 'it-tds-cert-16a'],
    ['Income Tax', 'Form 16', 'it-form-16'],
    ['Advance tax(45%)', 'ITNS 280', ADVANCE_TAX_FAMILY],
    ['Income Tax Return', 'ITR -6', 'it-itr'],
    ['Gratuity Trust ITR filing', 'ITR-5', 'it-gratuity-trust-itr'],
    ['TP Filing - Safe Harbour Application', 'Form 3CEFA', 'it-tp-3cefa'],
    ['Direct Tax', 'TDS Return-Form 138', 'it-tds-24q'],
    ['Direct Tax', 'TDS Return-Form 144', 'it-tds-27q'],
    ['Direct Tax', 'TCS Return-Form 143', 'it-tcs-27eq'],
    ['Income Tax', 'Form 130', 'it-form-16'],
    ['SFT Filing', 'SFT', 'it-sft'],
    ['TP Filing - Master File', 'Form 3CEAA', 'it-tp-3ceaa'],
    ['TP Filing - CA Certification', 'Form 3CEB', 'it-tp-3ceb'],
    ['Tax Audit Report', 'Form 3CA/CD', 'it-tax-audit'],
    ['PF - Provident Funds', 'PF form', 'labour-pf-payment'],
    ['ESI', 'Half yearly return', 'labour-esi-return'],
    ['ESI', 'Monthly contribution', 'labour-esi-payment'],
    ['Professional Tax - Monthly', 'Form V', 'pt-monthly'],
    ['Professional Tax - Annually', '', 'pt-annual'],
    ['Integrated Annual Returns', 'Form 1', 'labour-integrated-annual-return'],
    ['NPS', 'Deposit', 'payroll-nps'],
    ['Payroll', '-', `activity:${ACTIVITY.payroll}`],
    ['Vendor Payments', '', `activity:${ACTIVITY.vendorPayments}`],
    ['MPR', 'Softex', 'stpi-mpr'],
    ['MPR', 'MPR- Form', 'stpi-mpr'],
    ['Softex filing', 'MPR for August', 'stpi-mpr'],
    ['Softex filing', 'Softex', 'stpi-softex'],
    ['Softex filing', 'EDR', 'stpi-softex'],
    ['MSME - Half Yearly Filing', 'Form 1', MSME_FAMILY],
    ['Reconciliation of Share Capital Audit Report', 'PAS 6', 'mca-pas-6'],
    ['ROC - Filing for FY 2025-26', 'AOC-4', 'mca-aoc-4'],
    ['ROC - Filing for FY 2025-26', 'MGT - 7', 'mca-mgt-7'],
    ['DIR 3KYC', 'Web/e-form', 'mca-dir3-kyc'],
    ['MCA', 'DPT-3', 'mca-dpt-3'],
    ['FEMA', 'Form FLA', 'fema-fla'],
    ['IEC', '', 'dgft-iec-update'],
    ['APR', '', 'apr-annual'],
    ['POSH Act', 'Annual Return', 'posh-annual'],
    ['S&E Renewal', 'Form-III', `activity:${ACTIVITY.shopsRenewal}`],
    ['Trade License', 'Renewal', `activity:${ACTIVITY.tradeLicence}`],
    ['Salary Revision Letters', 'Appraisal letters', 'ignore'],
    ['Employee Termination', '', 'ignore'],
    ['1st Board Meeting for FY 2026-27', 'BM/01/2026-27', 'ignore'],
    ['Inward remittance knock off', '', 'ignore'],
    ['Labour Welfare Fund', '', 'lwf-annual'],
    ['Holiday List Submission', '', 'labour-holiday-list'],
    ['Some New Filing', 'Form XIII', 'none'],
  ])('maps %s | %s to %s', (act, form, expected) => {
    expect(target(lookupAlias({ act, form }))).toBe(expected);
  });

  it('collapses the labour registers block, by its heading or by the Act of a register', () => {
    const inBlock = lookupAlias({ act: 'Shops and Establishments', form: 'Register of wages', section: 'Labour Registers' });
    expect(inBlock).toMatchObject({ kind: 'obligation', obligationId: 'labour-registers', collapse: true });
    expect(lookupAlias({ act: 'Disability Act', form: 'Rights of persons with disabilities', section: 'Payroll Registers' })).toMatchObject({
      obligationId: 'labour-registers',
    });
    expect(lookupAlias({ act: 'The Minimum Wages Act', form: 'Master Roll' })).toMatchObject({ obligationId: 'labour-registers', collapse: true });
    // Outside the block, a Shops and Establishments renewal is not a register.
    expect(target(lookupAlias({ act: 'Shops and Establishments', form: 'Renewal' }))).toBe(`activity:${ACTIVITY.shopsRenewal}`);
  });

  it('points every default rule at a known obligation or activity', () => {
    const obligations = new Set([...COMPLIANCE_OBLIGATIONS.map((o) => o.id), ...Object.keys(PLANNED_OBLIGATION_SHAPES), ADVANCE_TAX_FAMILY, MSME_FAMILY]);
    const activities = new Set(ACTIVITY_SEED.map((a) => a.id));
    for (const rule of DEFAULT_ALIAS_RULES) {
      if (rule.target.kind === 'obligation') expect(obligations, rule.id).toContain(rule.target.obligationId);
      if (rule.target.kind === 'activity') expect(activities, rule.id).toContain(rule.target.activityKey);
    }
    expect(COMPLIANCE_OBLIGATIONS.map((o) => o.id)).toEqual(expect.arrayContaining(['it-advance-tax-q1', 'mca-msme-1-apr', 'mca-msme-1-oct']));
  });
});

describe('firm aliases', () => {
  it('win over the defaults, from the exact pair down to one column', () => {
    const lookup = createAliasLookup([
      { actKey: 'Direct Tax', formKey: 'TDS Payment', target: 'ignore' },
      { actKey: 'labourregisters', formKey: '*', target: 'activity', activityKey: 'ACT-026' },
      { actKey: '*', formKey: 'form3cefa', target: 'obligation', obligationId: 'it-tp-3ceb' },
      { actKey: 'gratuitytrustitrfiling', formKey: '*', target: 'ignore' },
    ]);
    expect(lookup({ act: 'Direct Tax', form: 'TDS Payment' })).toMatchObject({ kind: 'ignore', source: 'firm', rule: 'firm: directtax|tdspayment' });
    expect(lookup({ act: 'Integrated Register', form: 'Form 2', section: 'Labour Registers' })).toMatchObject({ kind: 'activity', activityKey: 'ACT-026' });
    expect(lookup({ act: 'TP Filing - Safe Harbour Application', form: 'Form 3CEFA' })).toMatchObject({ obligationId: 'it-tp-3ceb', source: 'firm' });
    expect(lookup({ act: 'Gratuity Trust ITR filing', form: 'ITR-5' })).toMatchObject({ kind: 'ignore', source: 'firm' });
    // Rows the firm aliases do not name still get the defaults.
    expect(lookup({ act: 'GST', form: 'GSTR 1' })).toMatchObject({ obligationId: 'gst-gstr-1', source: 'default' });
  });

  it('skips a firm alias that names no target', () => {
    const lookup = createAliasLookup([{ actKey: 'gst', formKey: 'gstr1', target: 'obligation', obligationId: null }]);
    expect(lookup({ act: 'GST', form: 'GSTR 1' })).toMatchObject({ source: 'default', obligationId: 'gst-gstr-1' });
  });

  it('marks a firm alias to the labour registers as a collapsing block', () => {
    const lookup = createAliasLookup([{ actKey: 'registers', formKey: '*', target: 'obligation', obligationId: 'labour-registers' }]);
    expect(lookup({ act: 'Registers', form: 'Form XII' })).toMatchObject({ obligationId: 'labour-registers', collapse: true });
  });
});
