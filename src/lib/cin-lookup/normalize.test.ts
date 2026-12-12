import { describe, expect, it } from 'vitest';
import { FALCON_COMPANY_SAMPLE_FLAT, FALCON_COMPANY_SAMPLE_NESTED } from './fixtures';
import { hasCompanyRecord, normalizeCompanyResponse } from './normalize';
import { isValidCin } from './validate';

describe('normalizeCompanyResponse', () => {
  it('reads the flat sample from the master-data page', () => {
    const data = normalizeCompanyResponse(FALCON_COMPANY_SAMPLE_FLAT, 'U93000MH2015PTC267169');
    expect(data).toMatchObject({
      cin: 'U93000MH2015PTC267169',
      name: 'ACME SERVICES PRIVATE LIMITED',
      status: 'Active',
      roc: 'RoC-Mumbai',
      companyClass: 'Private',
      subCategory: 'Non-govt company',
      listed: 'Unlisted',
      incorporationDate: '2015-08-06',
      authorisedCapital: '100000',
      paidUpCapital: '100000',
      address: '12 Marine Drive, Fort, Mumbai, Maharashtra',
      pincode: '400001',
      state: 'Maharashtra',
      email: 'accounts@acme.example',
    });
  });

  it('drops the AS-PER-THE-RECORDS placeholders', () => {
    const data = normalizeCompanyResponse(FALCON_COMPANY_SAMPLE_FLAT, 'U93000MH2015PTC267169');
    expect(data.lastAgmDate).toBe('');
    expect(data.lastBalanceSheetDate).toBe('');
  });

  it('pads a DIN that lost its leading zero and turns DD/MM/YYYY into ISO', () => {
    const data = normalizeCompanyResponse(FALCON_COMPANY_SAMPLE_FLAT, 'U93000MH2015PTC267169');
    expect(data.directors).toEqual([
      { din: '07182956', name: 'ASHA RAO', designation: 'Director', appointmentDate: '2015-08-06' },
      { din: '07182957', name: 'VIKRAM SETH', designation: 'Director', appointmentDate: '2015-08-06' },
    ]);
  });

  it('reads the One API shape, where contact, filings and directors sit inside company_details', () => {
    const data = normalizeCompanyResponse(FALCON_COMPANY_SAMPLE_NESTED, 'U72900KA2020FTC123456');
    expect(data.address).toBe('4th Floor, Prestige Tech Park, Bangalore');
    expect(data.email).toBe('cs@globex.example');
    expect(data.lastAgmDate).toBe('2022-09-30');
    expect(data.directors).toHaveLength(1);
    expect(data.subCategory).toBe('Subsidiary of Foreign Company');
  });

  it('unwraps a data envelope and keeps the requested CIN when the record has none', () => {
    const data = normalizeCompanyResponse({ data: { company_details: { company_name: 'X LTD' } } }, 'u12345ka2024ptc123456');
    expect(data.cin).toBe('U12345KA2024PTC123456');
    expect(data.name).toBe('X LTD');
  });

  it('drops a repeated director, an empty row and a signatory with no DIN', () => {
    const data = normalizeCompanyResponse(
      {
        company_details: { company_name: 'X' },
        directors: [
          { din: '1', director_name: 'A' },
          { din: '00000001', director_name: 'A' },
          {},
          { din: '', director_name: 'C SECRETARY', designation: 'Company Secretary' },
          { din: 'ABCDE1234F', director_name: 'M MANAGER', designation: 'Manager' },
        ],
      },
      'U1',
    );
    expect(data.directors.map((d) => d.name)).toEqual(['A']);
  });

  it('turns formatted amounts into digits', () => {
    const data = normalizeCompanyResponse({ company_details: { company_name: 'X', auth_capital: '10,00,000.00', paid_capital: 250000 } }, 'U1');
    expect(data.authorisedCapital).toBe('1000000');
    expect(data.paidUpCapital).toBe('250000');
  });
});

describe('hasCompanyRecord', () => {
  it('is false for an empty answer', () => {
    expect(hasCompanyRecord(normalizeCompanyResponse({}, 'U1'))).toBe(false);
  });
});

describe('isValidCin', () => {
  it('accepts a CIN in any case and rejects the rest', () => {
    expect(isValidCin('u93000mh2015ptc267169')).toBe(true);
    expect(isValidCin('AAA-1234')).toBe(false);
    expect(isValidCin('U93000MH2015PTC26716')).toBe(false);
  });
});
