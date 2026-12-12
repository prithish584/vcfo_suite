import { describe, expect, it } from 'vitest';
import { catalogEntry } from '@/lib/ask/field-catalog';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import {
  IDENTITY,
  obligationNeedSpecs,
  registrationNeedSpecs,
  resolvePortalNeeds,
  summarisePortalNeeds,
  type PortalNeedSources,
} from '@/lib/compliance/portal-needs';
import { serviceLineOf } from '@/lib/compliance/service-lines';

const TITLES: Record<string, string> = {
  'pre-12': 'Certificate of Incorporation',
  'pre-14': 'Registered Office Address',
  'pre-15': 'Proposed Directors',
  'reg-4': 'GST Registration',
};

function sources(over: Partial<PortalNeedSources> = {}): PortalNeedSources {
  return {
    subjectValue: () => undefined,
    checklistValue: () => null,
    registrationNumber: () => null,
    docs: [],
    directors: [],
    stepTitle: (s) => TITLES[s] ?? null,
    ...over,
  };
}

const specsFor = (id: string) => {
  const o = COMPLIANCE_OBLIGATIONS.find((x) => x.id === id)!;
  return obligationNeedSpecs(id, serviceLineOf({ obligationId: o.id, authority: o.authority, compliance: o.complianceArea, particular: o.particular }));
};

describe('obligationNeedSpecs', () => {
  it('gives every seeded compliance a list that ends with a person pressing Submit', () => {
    for (const o of COMPLIANCE_OBLIGATIONS) {
      const specs = specsFor(o.id);
      expect(specs.length, o.id).toBeGreaterThan(0);
      expect(specs.some((s) => s.key === 'submit'), o.id).toBe(true);
      expect(new Set(specs.map((s) => s.key)).size, o.id).toBe(specs.length);
    }
  });

  it('puts values first and the portal steps last', () => {
    const kinds = specsFor('gst-gstr-3b').map((s) => s.kind);
    expect(kinds[0]).toBe('value');
    expect(kinds.lastIndexOf('value')).toBeLessThan(kinds.indexOf('document'));
    expect(kinds.indexOf('portal')).toBeGreaterThan(kinds.lastIndexOf('document'));
    expect(specsFor('gst-gstr-3b').map((s) => s.key)).toEqual(['gstin', 'sales', 'purchases', 'sign-in', 'otp', 'sign', 'submit']);
  });

  it('asks a TDS return for TAN and PAN, an ROC form for CIN, DIN and DSC, and an LLP form for its LLPIN', () => {
    expect(specsFor('it-tds-26q').slice(0, 2).map((s) => s.key)).toEqual(['tan', 'pan']);
    expect(specsFor('mca-aoc-4').slice(0, 3).map((s) => s.key)).toEqual(['cin', 'din', 'dsc']);
    expect(specsFor('llp-form-11')[0]!.key).toBe('llpin');
    expect(specsFor('labour-pf-payment').map((s) => s.key)).toContain('pf-code');
    expect(specsFor('it-tds-payment').map((s) => s.key)).toContain('pay');
  });
});

describe('IDENTITY places agree with the Ask field catalog', () => {
  const pairs: Array<[keyof typeof IDENTITY, string]> = [
    ['pan', 'company.pan'],
    ['tan', 'company.tan'],
    ['cin', 'company.cin'],
    ['gstin', 'company.gstin'],
    ['pfCode', 'company.pf_code'],
    ['esiCode', 'company.esi_code'],
    ['incorporated', 'company.incorporation_date'],
    ['office', 'office.address'],
  ];
  it.each(pairs)('%s matches %s', (id, key) => {
    const entry = catalogEntry(key)!;
    expect(entry).toBeDefined();
    for (const src of IDENTITY[id].sources) {
      if (src.from === 'checklist') expect(entry.uses).toContainEqual(expect.objectContaining({ source: 'checklist', ref: src.step, field: src.field }));
      if (src.from === 'registration') expect(entry.uses).toContainEqual(expect.objectContaining({ source: 'registration', ref: src.step, field: 'number' }));
    }
  });
});

describe('resolvePortalNeeds', () => {
  it('takes the filing’s own value first, then the checklist, and says where it came from', () => {
    const [own] = resolvePortalNeeds([IDENTITY.gstin], sources({ subjectValue: (f) => (f === 'gstin' ? '36AABCX1234Z1Z5' : undefined) }));
    expect(own).toMatchObject({ state: 'have', value: '36AABCX1234Z1Z5', from: 'The fields on this page' });

    const [fromReg] = resolvePortalNeeds([IDENTITY.gstin], sources({ registrationNumber: (s) => (s === 'reg-4' ? '36AABCX1234Z1Z5' : null) }));
    expect(fromReg).toMatchObject({ state: 'have', from: 'GST Registration' });

    const [fromStep] = resolvePortalNeeds([IDENTITY.pan], sources({ checklistValue: (s, f) => (s === 'pre-12' && f === 'pan' ? ' AABCX1234Z ' : null) }));
    // PAN and TAN show only their ends, as on the client home.
    expect(fromStep).toMatchObject({ state: 'have', value: 'AAB•••4Z', from: 'Certificate of Incorporation' });
  });

  it('says where to fill a missing value: this page when the filing has the field, else the checklist step', () => {
    const [onPage] = resolvePortalNeeds([IDENTITY.tan], sources({ subjectValue: (f) => (f === 'tan' ? '' : undefined) }));
    expect(onPage).toMatchObject({ state: 'missing', todo: 'Fill it in the fields on this page' });
    const [inStep] = resolvePortalNeeds([IDENTITY.tan], sources());
    expect(inStep).toMatchObject({ state: 'missing', todo: 'Fill it in Certificate of Incorporation' });
    const [dsc] = resolvePortalNeeds([IDENTITY.dsc], sources());
    expect(dsc).toMatchObject({ state: 'missing', todo: 'Add it in Proposed Directors' });
  });

  it('reads directors for DIN and DSC', () => {
    const directors = [
      { name: '', din: '', hasDsc: false, dscExpiry: '' },
      { name: 'Asha Rao', din: '01234567', hasDsc: true, dscExpiry: '2027-03-31' },
      { name: 'Ravi Kumar', din: '07654321', hasDsc: false, dscExpiry: '' },
    ];
    const [din, dsc] = resolvePortalNeeds([IDENTITY.din, IDENTITY.dsc], sources({ directors }));
    expect(din).toMatchObject({ state: 'have', value: '01234567 · Asha Rao (+1 more)' });
    expect(dsc).toMatchObject({ state: 'have', value: 'Asha Rao holds a DSC, valid to 2027-03-31' });
  });

  it('matches documents by label and reads their state', () => {
    const specs = specsFor('gst-gstr-3b');
    const needs = resolvePortalNeeds(
      specs,
      sources({
        docs: [
          { label: 'Sales register Nov 2026', status: 'Accepted', fileName: 'sales-nov.xlsx' },
          { label: 'Purchase register and 2B', status: 'To review' },
        ],
      }),
    );
    const by = Object.fromEntries(needs.map((n) => [n.key, n]));
    expect(by.sales).toMatchObject({ state: 'have', value: 'sales-nov.xlsx' });
    expect(by.purchases).toMatchObject({ state: 'review' });
    expect(by.submit).toMatchObject({ state: 'portal' });
    expect(by.gstin).toMatchObject({ state: 'missing' });
    expect(summarisePortalNeeds(needs)).toEqual({ have: 1, missing: 1, review: 1, portal: 4, blocking: 2, ready: false });
  });

  it('does not count optional documents as blocking', () => {
    const needs = resolvePortalNeeds(specsFor('gst-gstr-1'), sources({ subjectValue: (f) => (f === 'gstin' ? 'X' : undefined), docs: [{ label: 'Sales register', status: 'Accepted' }] }));
    expect(needs.find((n) => n.key === 'credit-notes')).toMatchObject({ state: 'missing', required: false });
    expect(summarisePortalNeeds(needs).ready).toBe(true);
  });
});

describe('registrationNeedSpecs', () => {
  it('lists the identity values, each paper the step needs, then the portal steps', () => {
    const specs = registrationNeedSpecs('reg-1', ['Self-attested COI', 'PAN', "Directors' KYC"]);
    expect(specs.map((s) => s.key)).toEqual(['cin', 'pan', 'incorporated', 'office', 'paper-0', 'paper-1', 'paper-2', 'sign-in', 'otp', 'sign', 'submit']);
    expect(specs.find((s) => s.key === 'sign-in')!.label).toBe('EPFO employer sign-in');
    const needs = resolvePortalNeeds(specs, sources({ docs: [{ label: 'COI', status: 'Accepted' }, { label: 'Directors KYC pack', status: 'Asked' }] }));
    expect(needs.find((n) => n.key === 'paper-0')).toMatchObject({ state: 'have' });
    expect(needs.find((n) => n.key === 'paper-2')).toMatchObject({ state: 'missing', todo: 'Asked from the client; not received yet' });
  });
});
