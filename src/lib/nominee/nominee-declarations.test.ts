import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';

import { assertIncorpDocxWordXmlValid } from '@/lib/incorporation-docs/docx-validate';
import {
  isNomineeForm,
  nomineeDeclarationDocx,
  nomineeDeclarationFilename,
  nomineeFactsFromState,
} from './nominee-declarations';

const state = {
  'pre-12': { responses: { incorporatedCompanyName: 'Acme India Private Limited', cin: 'U12345TG2026PTC000001' } },
  'pre-16': { responses: { shareholderNominee: 'Ravi Kumar', shareholderAuthorizedPerson: 'Jane Doe' } },
} as never;

const project = {
  companyName: 'Acme',
  parentEntityName: 'Acme Inc.',
  parentEntityAddress: '1 Main Street, Austin, Texas',
  parentEntityRegistrationNumber: 'DE-7788',
};

function documentText(buf: Buffer): string {
  const xml = new PizZip(buf).file('word/document.xml')!.asText();
  return xml.replace(/<[^>]+>/g, '');
}

describe('nominee declarations (MGT-4 and MGT-5 drafts)', () => {
  it('reads the company, nominee and beneficial owner', () => {
    const f = nomineeFactsFromState(state, project);
    expect(f).toMatchObject({
      companyName: 'Acme India Private Limited',
      cin: 'U12345TG2026PTC000001',
      nomineeName: 'Ravi Kumar',
      beneficialOwnerName: 'Acme Inc.',
      authorisedPerson: 'Jane Doe',
    });
  });

  it('builds a valid MGT-4 draft naming the nominee and the beneficial owner', () => {
    const buf = nomineeDeclarationDocx('mgt-4', nomineeFactsFromState(state, project));
    assertIncorpDocxWordXmlValid(buf);
    const text = documentText(buf);
    expect(text).toContain('FORM NO. MGT-4');
    expect(text).toContain('I, Ravi Kumar, declare under section 89(1)');
    expect(text).toContain('Acme Inc.');
    expect(text).toContain('DRAFT');
  });

  it('builds a valid MGT-5 draft signed for the beneficial owner', () => {
    const buf = nomineeDeclarationDocx('mgt-5', nomineeFactsFromState(state, project));
    assertIncorpDocxWordXmlValid(buf);
    const text = documentText(buf);
    expect(text).toContain('FORM NO. MGT-5');
    expect(text).toContain('registered in the name of Ravi Kumar');
    expect(text).toContain('Jane Doe, authorised signatory, for and on behalf of Acme Inc.');
  });

  it('leaves blanks where nothing is known', () => {
    const f = nomineeFactsFromState({} as never, {});
    const text = documentText(nomineeDeclarationDocx('mgt-4', f));
    expect(text).toContain('I, ____________________, declare');
  });

  it('checks the form and names the file', () => {
    expect(isNomineeForm('mgt-4')).toBe(true);
    expect(isNomineeForm('mgt-6')).toBe(false);
    expect(nomineeDeclarationFilename('mgt-5', 'Acme India Private Limited')).toBe('MGT-5-draft-Acme-India-Private-Limited.docx');
  });
});
