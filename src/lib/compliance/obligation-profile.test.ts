import { describe, expect, it } from 'vitest';

import {
  buildProfileView,
  cleanObligationParams,
  obligationParamFields,
  planObligations,
  profileCandidates,
  profileFromRegistrations,
  REGISTRATION_OBLIGATIONS,
} from '@/lib/compliance/obligation-profile';
import { COMPLIANCE_OBLIGATIONS, GENERAL_TDS_RETURNS, obligationById } from '@/lib/compliance/obligations-seed';
import { OBLIGATION_ACTIVITY } from '@/data/compliance-activities';
import { PLANNED_OBLIGATION_SHAPES, shapeOfObligation } from '@/lib/onboarding/tracker/resolve';

const ids = (plan: ReturnType<typeof planObligations>) => plan.map((p) => p.obligation.id);

describe('planObligations', () => {
  it('leaves opt-in obligations out without an include row, and keeps the rest as before', () => {
    const plan = ids(planObligations(COMPLIANCE_OBLIGATIONS, { entityLegalForm: 'company' }));
    expect(plan).not.toContain('stpi-softex');
    expect(plan).not.toContain('it-tds-24q');
    expect(plan).toContain('gst-gstr-3b');
    expect(plan).toEqual(
      COMPLIANCE_OBLIGATIONS.filter((o) => !o.optIn && o.appliesTo.company).map((o) => o.id),
    );
  });

  it('generates an opt-in obligation with an include row and skips one with an exclude row', () => {
    const plan = ids(
      planObligations(COMPLIANCE_OBLIGATIONS, {
        entityLegalForm: 'company',
        profile: [
          { obligationId: 'stpi-softex', mode: 'include' },
          { obligationId: 'gst-gstr-1', mode: 'exclude' },
        ],
      }),
    );
    expect(plan).toContain('stpi-softex');
    expect(plan).not.toContain('gst-gstr-1');
  });

  it('lets an include row override the questionnaire but never the legal form', () => {
    const exclude = (id: string) => id === 'it-tds-payment';
    expect(ids(planObligations(COMPLIANCE_OBLIGATIONS, { entityLegalForm: 'company', exclude }))).not.toContain('it-tds-payment');
    expect(
      ids(planObligations(COMPLIANCE_OBLIGATIONS, { entityLegalForm: 'company', exclude, profile: [{ obligationId: 'it-tds-payment', mode: 'include' }] })),
    ).toContain('it-tds-payment');
    expect(
      ids(planObligations(COMPLIANCE_OBLIGATIONS, { entityLegalForm: 'llp', profile: [{ obligationId: 'mca-pas-6', mode: 'include' }] })),
    ).not.toContain('mca-pas-6');
  });

  it('drops the general TDS return once a separate return is included', () => {
    const plan = ids(planObligations(COMPLIANCE_OBLIGATIONS, { entityLegalForm: 'company', profile: [{ obligationId: 'it-tds-26q', mode: 'include' }] }));
    expect(plan).toContain('it-tds-26q');
    for (const old of GENERAL_TDS_RETURNS) expect(plan).not.toContain(old);
  });

  it('keeps the general return when it has its own include row', () => {
    const plan = ids(
      planObligations(COMPLIANCE_OBLIGATIONS, {
        entityLegalForm: 'company',
        profile: [
          { obligationId: 'it-tds-26q', mode: 'include' },
          { obligationId: 'it-tds-return-q2', mode: 'include' },
        ],
      }),
    );
    expect(plan).toContain('it-tds-return-q2');
    expect(plan).not.toContain('it-tds-return-q1');
  });

  it('splits the dates at params.from: the old return before it, the new one from it', () => {
    const plan = planObligations(COMPLIANCE_OBLIGATIONS, {
      entityLegalForm: 'company',
      profile: [{ obligationId: 'it-tds-24q', mode: 'include', params: { from: '2026-11-01' } }],
    });
    expect(plan.find((p) => p.obligation.id === 'it-tds-24q')).toMatchObject({ dueFrom: '2026-11-01', dueBefore: null });
    expect(plan.find((p) => p.obligation.id === 'it-tds-return-q3')).toMatchObject({ dueFrom: null, dueBefore: '2026-11-01' });
  });

  it('switches at the earliest date when two returns replace the general one', () => {
    const plan = planObligations(COMPLIANCE_OBLIGATIONS, {
      entityLegalForm: 'company',
      profile: [
        { obligationId: 'it-tds-24q', mode: 'include', params: { from: '2027-02-01' } },
        { obligationId: 'it-tds-26q', mode: 'include', params: { from: '2026-11-01' } },
      ],
    });
    expect(plan.find((p) => p.obligation.id === 'it-tds-return-q1')?.dueBefore).toBe('2026-11-01');
  });
});

describe('off from a date (Scope tab)', () => {
  it('keeps an obligation turned off from a date, with its periods due before that date only', () => {
    const plan = planObligations(COMPLIANCE_OBLIGATIONS, {
      entityLegalForm: 'company',
      profile: [{ obligationId: 'gst-gstr-1', mode: 'exclude', params: { from: '2026-12-01' } }],
    });
    const entry = plan.find((p) => p.obligation.id === 'gst-gstr-1');
    expect(entry?.dueBefore).toBe('2026-12-01');
  });

  it('drops it entirely when it is off with no date', () => {
    const plan = planObligations(COMPLIANCE_OBLIGATIONS, {
      entityLegalForm: 'company',
      profile: [{ obligationId: 'gst-gstr-1', mode: 'exclude' }],
    });
    expect(ids(plan)).not.toContain('gst-gstr-1');
  });
});

describe('cleanObligationParams', () => {
  it('keeps a whole due day, a state and an ISO start date, and drops anything else', () => {
    expect(cleanObligationParams({ dueDay: 10, state: ' Telangana ', from: '2026-04-01', extra: 1 })).toEqual({
      dueDay: 10,
      state: 'Telangana',
      from: '2026-04-01',
    });
    expect(cleanObligationParams({ dueDay: '20' })).toEqual({ dueDay: 20 });
    expect(cleanObligationParams({ dueDay: 0, from: '1 Apr 2026', state: '' })).toEqual({});
    expect(cleanObligationParams({ dueDay: 32 })).toEqual({});
    expect(cleanObligationParams(null)).toEqual({});
    expect(cleanObligationParams(['x'])).toEqual({});
  });
});

describe('obligationParamFields and profileCandidates', () => {
  it('offers a due day for next-month filings, a state for state-wise ones and a start date for replacements', () => {
    expect(obligationParamFields(obligationById('pt-monthly')!)).toEqual({ dueDay: true, state: true, from: false });
    expect(obligationParamFields(obligationById('it-tds-24q')!)).toEqual({ dueDay: false, state: false, from: true });
    expect(obligationParamFields(obligationById('stpi-softex')!)).toEqual({ dueDay: false, state: false, from: false });
  });

  it('lists the obligations the legal form allows', () => {
    const llp = profileCandidates(COMPLIANCE_OBLIGATIONS, 'llp').map((o) => o.id);
    expect(llp).toContain('llp-form-11');
    expect(llp).not.toContain('mca-pas-6');
  });
});

describe('profileFromRegistrations', () => {
  it('excludes what a Compliances start does not hold and includes the opt-in filings of what it holds', () => {
    const rows = profileFromRegistrations(COMPLIANCE_OBLIGATIONS, { startPoint: 'compliances', held: ['gst', 'tan', 'pf', 'pt', 'se', 'iec', 'stpi'] });
    const by = new Map(rows.map((r) => [r.obligationId, r.mode]));
    expect(by.get('labour-esi-return')).toBe('exclude');
    expect(by.get('pt-monthly')).toBe('include');
    expect(by.get('stpi-softex')).toBe('include');
    expect(by.get('stpi-mpr')).toBe('include');
    expect(by.get('dgft-iec-update')).toBe('include');
    // Held registrations with ordinary filings need no row; GSTR-9C and the separate TDS returns stay a choice.
    expect(by.has('gst-gstr-3b')).toBe(false);
    expect(by.has('gst-gstr-9c')).toBe(false);
    expect(by.has('it-tds-24q')).toBe(false);
  });

  it('excludes every GST filing when GST is not held', () => {
    const rows = profileFromRegistrations(COMPLIANCE_OBLIGATIONS, { startPoint: 'compliances', held: [] });
    for (const id of REGISTRATION_OBLIGATIONS.gst) expect(rows.find((r) => r.obligationId === id)?.mode).toBe('exclude');
  });

  it('writes nothing for an Incorporation or Registrations start', () => {
    expect(profileFromRegistrations(COMPLIANCE_OBLIGATIONS, { startPoint: 'registrations', held: [] })).toEqual([]);
    expect(profileFromRegistrations(COMPLIANCE_OBLIGATIONS, { startPoint: 'incorporation', held: [] })).toEqual([]);
  });
});

describe('the opt-in catalogue additions (plan M2)', () => {
  const added = [
    'it-tds-24q',
    'it-tds-26q',
    'it-tds-27q',
    'it-tcs-27eq',
    'it-tds-cert-16a',
    'it-sft',
    'it-tp-3ceaa',
    'it-tp-3ceb',
    'it-tax-audit',
    'pt-monthly',
    'payroll-nps',
    'labour-registers',
    'stpi-mpr',
    'stpi-softex',
    'mca-pas-6',
    'dgft-iec-update',
    'gst-gstr-9c',
    'posh-annual',
    // Owner answers (9 Dec 2026), from WebPT's tracker.
    'it-gratuity-trust-itr',
    'it-tp-3cefa',
    'apr-annual',
    'pt-annual',
    'labour-integrated-annual-return',
    'labour-esi-payment',
    'lwf-annual',
    'labour-holiday-list',
  ];

  it('adds every obligation in the plan, each one opt-in', () => {
    for (const id of added) expect(obligationById(id)?.optIn, id).toBe(true);
    expect(COMPLIANCE_OBLIGATIONS.filter((o) => o.optIn).map((o) => o.id).sort()).toEqual([...added].sort());
    expect(new Set(COMPLIANCE_OBLIGATIONS.map((o) => o.id)).size).toBe(COMPLIANCE_OBLIGATIONS.length);
  });

  it('links each one to an activity, except SFT, GSTR-9C and APR, which have no statutory row in the master', () => {
    for (const id of added.filter((i) => !['it-sft', 'gst-gstr-9c', 'apr-annual'].includes(i))) expect(OBLIGATION_ACTIVITY[id], id).toBeTruthy();
  });

  it('periods each one as the tracker importer expects', () => {
    for (const id of added) expect(shapeOfObligation(obligationById(id)!), id).toBe(PLANNED_OBLIGATION_SHAPES[id]);
  });

  it('starts professional tax from the PT registration', () => {
    expect(obligationById('pt-monthly')?.triggerType).toBe('pt_registration');
  });
});

describe('buildProfileView', () => {
  it('shows the default, the row and the result for each obligation the legal form allows', () => {
    const view = buildProfileView(COMPLIANCE_OBLIGATIONS, {
      entityLegalForm: 'company',
      profile: [
        { obligationId: 'it-tds-24q', mode: 'include', source: 'tracker', params: { from: '2026-04-01' } },
        { obligationId: 'gst-gstr-1', mode: 'exclude', source: 'registrations', note: 'GST not held at onboarding.' },
      ],
    });
    const row = (id: string) => view.find((v) => v.obligationId === id)!;
    expect(row('it-tds-24q')).toMatchObject({ optIn: true, defaultOn: false, mode: 'include', source: 'tracker', effectiveOn: true, params: { from: '2026-04-01' } });
    expect(row('gst-gstr-1')).toMatchObject({ defaultOn: true, mode: 'exclude', effectiveOn: false, note: 'GST not held at onboarding.' });
    expect(row('stpi-softex')).toMatchObject({ optIn: true, defaultOn: false, mode: null, effectiveOn: false });
    // The general return is still on for dues before the switch date, and the view says what replaces it.
    expect(row('it-tds-return-q1')).toMatchObject({ effectiveOn: true, supersededBy: ['it-tds-24q'] });
    expect(view.some((v) => v.obligationId === 'llp-form-11')).toBe(false);
  });
});
