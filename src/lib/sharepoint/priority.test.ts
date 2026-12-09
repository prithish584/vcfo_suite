import { describe, expect, it } from 'vitest';
import { byFetchPriority, fetchPriority } from './priority';

describe('fetchPriority', () => {
  it('reads KYC, Basic Data, Incorporation and Foreign Entity Docs before the rest', () => {
    const paths = [
      'Acme/Payroll/Aug-2026/paysheet.xlsx',
      'Acme/Invoices/INV-0042.pdf',
      'Acme/Notes.docx',
      'Acme/Foreign Entity Docs/Certificate.pdf',
      'Acme/KYC/Asha Rao/scan.pdf',
      'Acme/Acme Basic Data.xlsx',
      'Acme/Incorporation/SPICe+ SRN.pdf',
    ];
    expect(byFetchPriority(paths.map((path) => ({ path }))).map((f) => f.path)).toEqual([
      'Acme/KYC/Asha Rao/scan.pdf',
      'Acme/Acme Basic Data.xlsx',
      'Acme/Incorporation/SPICe+ SRN.pdf',
      'Acme/Foreign Entity Docs/Certificate.pdf',
      'Acme/Notes.docx',
      'Acme/Invoices/INV-0042.pdf',
      'Acme/Payroll/Aug-2026/paysheet.xlsx',
    ]);
  });

  it('puts an archived copy below a plain one, and keeps the folder order among equals', () => {
    expect(fetchPriority('Acme/Archive/KYC/pan.pdf')).toBeLessThan(fetchPriority('Acme/KYC/pan.pdf'));
    expect(byFetchPriority([{ path: 'b.pdf' }, { path: 'a.pdf' }]).map((f) => f.path)).toEqual(['b.pdf', 'a.pdf']);
  });
});
