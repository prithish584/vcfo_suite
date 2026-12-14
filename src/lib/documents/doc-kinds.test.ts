import { describe, expect, it } from 'vitest';
import { docKindOfNeed, filesForNeed, type DocFile } from '@/lib/documents/doc-kinds';

const f = (label: string, fileName: string, stepId?: string, status = 'Approved', replaced = false): DocFile => ({ label, fileName, stepId, status, replaced });

describe('docKindOfNeed', () => {
  it('names the standing kind of a need', () => {
    expect(docKindOfNeed('Self-attested COI')).toBe('coi');
    expect(docKindOfNeed('PAN')).toBe('company-pan');
    expect(docKindOfNeed('TAN')).toBe('tan');
    expect(docKindOfNeed('MOA')).toBe('moa');
    expect(docKindOfNeed('AOA')).toBe('aoa');
    expect(docKindOfNeed('Rental Deed')).toBe('rental-deed');
    expect(docKindOfNeed('Rental agreement')).toBe('rental-deed');
    expect(docKindOfNeed('Bank Details')).toBe('bank-details');
    expect(docKindOfNeed("Directors' KYC")).toBe('directors-kyc');
    expect(docKindOfNeed('KYC of 2 witnesses (for LUT)')).toBe('witness-kyc');
    expect(docKindOfNeed('PAN of the director')).toBe('directors-kyc');
  });

  it('matches no purpose-bound document across places', () => {
    expect(docKindOfNeed('Board Resolution')).toBeNull();
    expect(docKindOfNeed('Authorisation Letter')).toBeNull();
    expect(docKindOfNeed('List of services / goods traded')).toBeNull();
    expect(docKindOfNeed('Bank statement for November')).toBeNull(); // a statement is for one month
  });
});

describe('filesForNeed', () => {
  it('finds the company PAN but not a director PAN or the TAN', () => {
    const files = [
      f('Copy of Permanent Account Number (PAN) Card', 'pan_director.pdf', 'pre-6'),
      f('Tax Deduction and Collection Account Number (TAN)', 'tan.pdf', 'pre-12'),
      f('Permanent Account Number (PAN) Card', 'company-pan.pdf', 'pre-12'),
    ];
    expect(filesForNeed('PAN', files).map((x) => x.fileName)).toEqual(['company-pan.pdf']);
    expect(filesForNeed('TAN', files).map((x) => x.fileName)).toEqual(['tan.pdf']);
  });

  it("skips the foreign parent's COI on step 1", () => {
    const files = [f('Certificate of Incorporation (COI) of the foreign entity', 'parent-coi.pdf', 'pre-1'), f('Certificate of Incorporation', 'coi.pdf', 'pre-12')];
    expect(filesForNeed('Self-attested COI', files).map((x) => x.fileName)).toEqual(['coi.pdf']);
  });

  it('takes the bank welcome letter but never a bank statement', () => {
    const files = [f('Bank statement', 'bank_statement_nov.pdf'), f('Bank welcome letter', 'welcome.pdf', 'post-3')];
    expect(filesForNeed('Bank Details', files).map((x) => x.fileName)).toEqual(['welcome.pdf']);
  });

  it('takes the rent deed from the office proof step, and a director ID for Directors KYC', () => {
    const files = [f('Lease deed / Rent Agreement', 'rent.pdf', 'pre-14'), f('Copy of Aadhaar', 'aadhaar.pdf', 'pre-6')];
    expect(filesForNeed('Rental Deed', files).map((x) => x.fileName)).toEqual(['rent.pdf']);
    expect(filesForNeed("Directors' KYC", files).map((x) => x.fileName)).toEqual(['aadhaar.pdf']);
  });

  it('skips replaced files and open asks', () => {
    const files = [f('MOA', 'moa-old.pdf', undefined, 'Replaced', true), f('MOA', '', undefined, 'Missing')];
    expect(filesForNeed('MOA', files)).toEqual([]);
  });

  it('reads the file name when the label says little', () => {
    expect(filesForNeed('AOA', [f('Upload', 'Acme_Articles_of_Association.pdf')])).toHaveLength(1);
  });
});
