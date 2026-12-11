import { describe, expect, it } from 'vitest';
import { FALCON_COMPANY_SAMPLE_FLAT, FALCON_COMPANY_SAMPLE_NESTED } from './fixtures';
import { normalizeCompanyResponse } from './normalize';
import { companyToChecklistFacts, companyToFormFacts, registeredAddressOf } from './prefill';

const acme = normalizeCompanyResponse(FALCON_COMPANY_SAMPLE_FLAT, 'U93000MH2015PTC267169');
const globex = normalizeCompanyResponse(FALCON_COMPANY_SAMPLE_NESTED, 'U72900KA2020FTC123456');

describe('companyToFormFacts', () => {
  it('fills the identity fields and moves an Incorporation start to Compliance', () => {
    expect(companyToFormFacts(acme, { stage: 'Pre-Incorporation' })).toEqual({
      cin: 'U93000MH2015PTC267169',
      companyName: 'ACME SERVICES PRIVATE LIMITED',
      subsidiaryLegalName: 'ACME SERVICES PRIVATE LIMITED',
      subsidiaryRegisteredAddress: '12 Marine Drive, Fort, Mumbai, Maharashtra - 400001',
      incorporationDate: '2015-08-06',
      stage: 'Operational Readiness',
      entityLegalForm: 'company',
      clientEmail: 'accounts@acme.example',
    });
  });

  it('keeps a later start the person already chose', () => {
    expect(companyToFormFacts(acme, { stage: 'Post-Incorporation' }).stage).toBeUndefined();
  });

  it('marks a foreign subsidiary only when MCA says so', () => {
    expect(companyToFormFacts(globex, { stage: 'Pre-Incorporation' })).toMatchObject({
      ownershipType: 'subsidiary',
      companyType: 'foreign',
    });
    expect(companyToFormFacts(acme, { stage: 'Pre-Incorporation' }).ownershipType).toBeUndefined();
  });

  it('leaves the client email alone when MCA has no usable address', () => {
    expect(companyToFormFacts({ ...acme, email: 'not an email' }, { stage: 'Pre-Incorporation' }).clientEmail).toBeUndefined();
  });
});

describe('registeredAddressOf', () => {
  it('does not add the pincode twice', () => {
    expect(registeredAddressOf({ ...acme, address: 'Fort, Mumbai 400001' })).toBe('Fort, Mumbai 400001');
  });
});

describe('companyToChecklistFacts', () => {
  it('writes capital in Indian figures and matches the state to the checklist list', () => {
    expect(companyToChecklistFacts(globex)).toEqual({
      capital: { authorisedShareCapital: '10,00,000', paidUpShareCapital: '5,00,000' },
      registeredOffice: {
        registeredOfficeCompleteAddress: '4th Floor, Prestige Tech Park, Bangalore - 560103',
        registeredOfficeState: 'Karnataka',
      },
    });
  });

  it('leaves out what MCA did not give', () => {
    const facts = companyToChecklistFacts({ ...acme, authorisedCapital: '', paidUpCapital: '', state: '', address: '', pincode: '' });
    expect(facts).toEqual({ capital: {}, registeredOffice: {} });
  });
});
