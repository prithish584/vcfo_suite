import { describe, expect, it } from 'vitest';
import {
  financialYearFolder,
  mirrorPath,
  monthFolder,
  pickServiceFolder,
  pickTopicFolder,
  serviceSuffix,
  servicesFor,
} from './mirror-path';

const anschem = [
  'Anschem - Audit',
  'Anschem - Cosec',
  'Anschem - DT and Int Tax',
  'Anschem - GST and IDT',
  'Anschem - Internal Audits',
  'Anschem - VCFO',
].map((name, i) => ({ id: `f${i}`, name }));

const acumatica = ['Acumatica - Audit', 'Acumatica_Direct Tax', 'Acumatica_ROC', 'Acumatica_VCFO'].map((name, i) => ({ id: `a${i}`, name }));

describe('period folders', () => {
  it('reads the Indian financial year from April', () => {
    expect(financialYearFolder(new Date('2026-12-16T00:00:00Z'))).toBe('FY 2026-27');
    expect(financialYearFolder(new Date('2027-03-31T00:00:00Z'))).toBe('FY 2026-27');
    expect(financialYearFolder(new Date('2026-04-01T00:00:00Z'))).toBe('FY 2026-27');
    expect(financialYearFolder(new Date('2026-03-31T00:00:00Z'))).toBe('FY 2025-26');
    expect(financialYearFolder(new Date('2099-05-01T00:00:00Z'))).toBe('FY 2099-00');
  });

  it('names months so they sort in time order', () => {
    expect(monthFolder(new Date('2026-12-16T00:00:00Z'))).toBe('2026-12 Dec');
    expect(monthFolder(new Date('2027-01-02T00:00:00Z'))).toBe('2027-01 Jan');
  });
});

describe('service folders', () => {
  it('reads the part after the client name', () => {
    expect(serviceSuffix('Anschem - GST and IDT')).toBe('GST and IDT');
    expect(serviceSuffix('Acumatica_ROC')).toBe('ROC');
    expect(serviceSuffix('Legal')).toBe('Legal');
  });

  it('picks the first service in order and matches whole words only', () => {
    expect(pickServiceFolder(anschem, ['ROC', 'Cosec', 'VCFO'])?.name).toBe('Anschem - Cosec');
    expect(pickServiceFolder(acumatica, ['ROC', 'Cosec', 'VCFO'])?.name).toBe('Acumatica_ROC');
    expect(pickServiceFolder(anschem, ['DT'])?.name).toBe('Anschem - DT and Int Tax');
    expect(pickServiceFolder(acumatica, ['DT', 'Direct Tax'])?.name).toBe('Acumatica_Direct Tax');
    // "Audit" holds the letters "dit" but not the word "DT".
    expect(pickServiceFolder([{ id: 'x', name: 'Zen - Audit' }], ['DT'])).toBeNull();
  });

  it('never picks the fallback folder as a service', () => {
    expect(pickServiceFolder([{ id: 'x', name: 'VCFO Suite Uploads' }], ['VCFO'])).toBeNull();
  });

  it('sends an assist filing to the service of its form', () => {
    expect(servicesFor('assist_filing', 'GSTR-3B')[0]).toBe('GST');
    expect(servicesFor('assist_filing', 'MGT-7')[0]).toBe('ROC');
    expect(servicesFor('assist_filing', 'TDS 26Q')[0]).toBe('DT');
    expect(servicesFor('assist_filing', null)[0]).toBe('ROC');
    expect(servicesFor('vault', 'GSTR-3B')).toEqual(['VCFO']);
  });
});

describe('topic folders', () => {
  it('keeps an existing folder name, even with the firm spelling', () => {
    expect(pickTopicFolder(['Bank Statements', 'Statutory Fillings'], { topic: 'Statutory Filings', aliases: ['Statutory Fillings'] })).toBe(
      'Statutory Fillings',
    );
    expect(pickTopicFolder(['Incorp Docs'], { topic: 'Incorporation Documents', aliases: ['Incorp Docs'] })).toBe('Incorp Docs');
  });

  it('uses the standard name when no folder matches', () => {
    expect(pickTopicFolder(['Bank Statements'], { topic: 'Client Uploads' })).toBe('Client Uploads');
  });
});

describe('mirrorPath', () => {
  const date = new Date('2026-12-16T00:00:00Z');

  it('builds the full path under a service folder', () => {
    const p = mirrorPath({ area: 'request', fileName: 'Bank stmt Nov.pdf', serviceFolder: 'Anschem - VCFO', topicSiblings: [], periodDate: date, label: 'Bank statements' });
    expect(p).toEqual({
      folder: 'Anschem - VCFO/Client Uploads/FY 2026-27/2026-12 Dec/Bank statements',
      relative: 'Anschem - VCFO/Client Uploads/FY 2026-27/2026-12 Dec/Bank statements/Bank stmt Nov.pdf',
      fallback: false,
    });
  });

  it('reuses the firm topic folder and adds no period for incorporation documents', () => {
    const p = mirrorPath({ area: 'milestone', fileName: 'MOA.pdf', serviceFolder: 'Acumatica_ROC', topicSiblings: ['Incorp Docs', 'SOP'], periodDate: date, label: 'MOA' });
    expect(p.relative).toBe('Acumatica_ROC/Incorp Docs/MOA/MOA.pdf');
  });

  it('falls back to VCFO Suite Uploads when no service folder matches', () => {
    const p = mirrorPath({ area: 'board_meeting', fileName: 'MoM.pdf', serviceFolder: null, topicSiblings: [], periodDate: date, label: '2026-12-16' });
    expect(p).toEqual({
      folder: 'VCFO Suite Uploads/Board meetings/FY 2026-27/2026-12-16',
      relative: 'VCFO Suite Uploads/Board meetings/FY 2026-27/2026-12-16/MoM.pdf',
      fallback: true,
    });
  });

  it('puts filing proofs where the proof copy already puts them', () => {
    const p = mirrorPath({ area: 'filing_proof', fileName: 'challan.pdf', serviceFolder: null, topicSiblings: [], periodDate: date, label: 'GSTR-3B Nov 2026' });
    expect(p).toEqual({ folder: 'Compliance proofs/GSTR-3B Nov 2026', relative: 'Compliance proofs/GSTR-3B Nov 2026/challan.pdf', fallback: false });
  });

  it('cleans names SharePoint refuses', () => {
    const p = mirrorPath({ area: 'vault', fileName: 'a:b?.pdf', serviceFolder: 'X - VCFO', topicSiblings: [], periodDate: date, label: 'PAN / TAN' });
    expect(p.relative).toBe('X - VCFO/VCFO Suite Vault/PAN - TAN/a-b-.pdf');
  });
});
