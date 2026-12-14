import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';

import { repeatFieldId } from '@/lib/checklist/checklist-repeat';
import { assertIncorpDocxWordXmlValid } from '@/lib/incorporation-docs/docx-validate';
import { isShareDoc, shareDocDocx, shareDocFilename, shareFactsFromState } from './share-docs';

const sub = (id: string, f: string) => repeatFieldId('subscribers', id, f);
const tr = (id: string, f: string) => repeatFieldId('transfers', id, f);

const state = {
  'pre-1': { responses: { nominalValuePerEquityShare: '10', paidUpShareCapital: '100000' } },
  'pre-12': { responses: { incorporatedCompanyName: 'Acme India Private Limited', cin: 'U12345TG2026PTC000001', dateOfIncorporation: '2026-11-01' } },
  'pre-16': {
    responses: {
      subscribers: 'a,b',
      [sub('a', 'name')]: 'Acme Inc.',
      [sub('a', 'bodyCorporateOrigin')]: 'foreign',
      [sub('a', 'shares')]: '9999',
      [sub('a', 'shareValue')]: '99990',
      [sub('b', 'name')]: 'Ravi Kumar',
      [sub('b', 'shares')]: '1',
      [sub('b', 'shareValue')]: '10',
    },
  },
  'post-7': { responses: { fcgprFircNumber: 'FIRC-77', fcgprAllotmentDate: '2026-11-20' } },
  'post-12': {
    responses: {
      transfers: 't1',
      [tr('t1', 'kind')]: 'nominee',
      [tr('t1', 'transferor')]: 'Ravi Kumar',
      [tr('t1', 'transferee')]: 'Sita Rao',
      [tr('t1', 'shares')]: '1',
      [tr('t1', 'distinctiveFrom')]: '10000',
      [tr('t1', 'distinctiveTo')]: '10000',
    },
  },
} as never;

const text = (buf: Buffer) => new PizZip(buf).file('word/document.xml')!.asText().replace(/<[^>]+>/g, '');

describe('share documents', () => {
  const facts = shareFactsFromState(state, { parentEntityName: 'Acme Inc.', parentEntityRegistrationNumber: 'DE-1' });

  it('reads holders, the foreign investor, FC-GPR answers and transfers', () => {
    expect(facts.holders.map((h) => [h.name, h.shares, h.foreign])).toEqual([
      ['Acme Inc.', 9999, true],
      ['Ravi Kumar', 1, false],
    ]);
    expect(facts.foreignInvestor.name).toBe('Acme Inc.');
    expect(facts.allotmentDate).toBe('2026-11-20');
    expect(facts.transfers).toHaveLength(1);
  });

  it('uses the parent as sole holder when no subscribers are listed', () => {
    const f = shareFactsFromState({ 'pre-1': { responses: { nominalValuePerEquityShare: '10', paidUpShareCapital: '100000' } } } as never, {
      parentEntityName: 'Parent Co',
    });
    expect(f.holders).toEqual([{ name: 'Parent Co', address: null, shares: 10000, amount: '100000', foreign: true }]);
  });

  it('builds SH-1 certificates with running distinctive numbers', () => {
    const buf = shareDocDocx('sh-1', facts);
    assertIncorpDocxWordXmlValid(buf);
    const t = text(buf);
    expect(t).toContain('FORM NO. SH-1');
    expect(t).toContain('1 to 9999');
    expect(t).toContain('10000 to 10000');
  });

  it('builds the FC-GPR certificate and declaration', () => {
    const cs = shareDocDocx('fcgpr-cs-certificate', facts);
    assertIncorpDocxWordXmlValid(cs);
    expect(text(cs)).toContain('FIRC-77');
    const decl = shareDocDocx('fcgpr-declaration', facts);
    assertIncorpDocxWordXmlValid(decl);
    expect(text(decl)).toContain('9999');
  });

  it('builds an SH-4 for a transfer', () => {
    const buf = shareDocDocx('sh-4', facts, 0);
    assertIncorpDocxWordXmlValid(buf);
    const t = text(buf);
    expect(t).toContain('FORM NO. SH-4');
    expect(t).toContain('Ravi Kumar');
    expect(t).toContain('Sita Rao');
  });

  it('checks the doc name and names the file', () => {
    expect(isShareDoc('sh-4')).toBe(true);
    expect(isShareDoc('mgt-4')).toBe(false);
    expect(shareDocFilename('sh-4', 'Acme India Private Limited', 1)).toBe('SH-4-2-draft-Acme-India-Private-Limited.docx');
  });
});
