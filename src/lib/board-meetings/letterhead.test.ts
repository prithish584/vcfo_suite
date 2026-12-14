import { describe, expect, it } from 'vitest';
import PizZip from 'pizzip';
import { assertIncorpDocxWordXmlValid } from '@/lib/incorporation-docs/docx-validate';
import { buildNotice } from './notice';
import { companyFactsFromState } from './company-facts';
import { noticeDocx, simpleDocx } from './notice-docx';
import { docxLetterhead, imageSize, letterheadKindOf, letterheadPathFromState } from './letterhead';

/** A 1x1 PNG whose header says 1200 x 300 pixels. */
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

/** A small Word letterhead with a picture in its header and no footer. */
function wordLetterhead(): Uint8Array {
  const src = simpleDocx([{ text: 'body' }], { header: [{ text: 'LETTERHEAD FROM WORD' }] });
  const zip = new PizZip(src);
  zip.file('word/_rels/header1.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/></Relationships>');
  zip.file('word/media/logo.png', png(10, 10));
  return zip.generate({ type: 'uint8array' });
}

const input = {
    companyName: 'Acme Private Limited',
    cin: 'U12345KA2026PTC000001',
    address: '1 MG Road, Bengaluru',
    kind: 'board',
    meetingNo: 'ACME/BM/2026-27/01',
    meetingDate: '2026-12-20',
    meetingTime: '11:00',
    secondZone: null,
    mode: 'in_person',
    venue: 'Registered office',
    noticeOn: '2026-12-13',
    to: [],
    signatory: null,
    agenda: [],
    teamsLink: null,
    bodyOverride: null,
  } as const;
const notice = () => buildNotice({ ...input, to: [], agenda: [] });

describe('letterhead', () => {
  it('reads the upload from the Company letterhead step and its kind', () => {
    expect(letterheadPathFromState({ 'post-9': { status: 'completed', responses: { letterheadFile: 'e1/post-9/lh.docx' } } } as never)).toBe('e1/post-9/lh.docx');
    expect(letterheadPathFromState({})).toBeNull();
    expect(letterheadKindOf('x/LH.DOCX')).toBe('docx');
    expect(letterheadKindOf('x/lh.jpg')).toBe('jpeg');
    expect(letterheadKindOf('x/lh.pdf')).toBeNull();
  });

  it('reads the size of a PNG', () => {
    expect(imageSize(png(1200, 300), 'png')).toEqual({ width: 1200, height: 300 });
  });

  it('copies a Word letterhead header with its picture', () => {
    const parts = docxLetterhead(wordLetterhead());
    expect(parts?.header.xml).toContain('LETTERHEAD FROM WORD');
    expect(parts?.header.files.map((f) => f.path)).toEqual(['media/logo.png']);
  });
});

describe('noticeDocx with a letterhead', () => {
  it('puts a Word letterhead header on the notice and keeps the company footer', () => {
    const file = noticeDocx(notice(), { data: wordLetterhead(), kind: 'docx' });
    expect(() => assertIncorpDocxWordXmlValid(file)).not.toThrow();
    const zip = new PizZip(file);
    expect(zip.file('word/header1.xml')!.asText()).toContain('LETTERHEAD FROM WORD');
    expect(zip.file('word/_rels/header1.xml.rels')!.asText()).toContain('media/logo.png');
    expect(zip.file('word/media/logo.png')).toBeTruthy();
    expect(zip.file('[Content_Types].xml')!.asText()).toContain('Extension="png"');
    expect(zip.file('word/footer1.xml')!.asText()).toContain('U12345KA2026PTC000001');
  });

  it('puts a picture letterhead across the top', () => {
    const file = noticeDocx(notice(), { data: png(1200, 300), kind: 'png' });
    expect(() => assertIncorpDocxWordXmlValid(file)).not.toThrow();
    const zip = new PizZip(file);
    const header = zip.file('word/header1.xml')!.asText();
    expect(header).toContain('r:embed="rIdLetterhead"');
    expect(zip.file('word/media/letterhead.png')).toBeTruthy();
  });

  it('prints agenda items picked from the library on the letterhead agenda page', () => {
    const doc = buildNotice({
      ...input,
      to: [],
      agenda: [
        { key: 'a1', libraryId: 'lib-auditor', text: 'To appoint the first statutory auditors of the Company', subs: [] },
        { key: 'a2', libraryId: 'lib-bank', text: 'To open a current account with a scheduled bank', subs: ['To authorise the directors to operate the account'] },
      ],
    } as never);
    const zip = new PizZip(noticeDocx(doc, { data: wordLetterhead(), kind: 'docx' }));
    const body = zip.file('word/document.xml')!.asText();
    expect(body).toContain('To appoint the first statutory auditors of the Company');
    expect(body).toContain('To open a current account with a scheduled bank');
    expect(body).toContain('To authorise the directors to operate the account');
    expect(zip.file('word/header1.xml')!.asText()).toContain('LETTERHEAD FROM WORD');
  });

  it('falls back to the name line when the letterhead cannot be read', () => {
    const zip = new PizZip(noticeDocx(notice(), { data: new Uint8Array([1, 2, 3]), kind: 'docx' }));
    expect(zip.file('word/header1.xml')!.asText()).toMatch(/acme private limited/i);
  });
});

describe('companyFactsFromState after INC-22', () => {
  const pre14 = { status: 'completed', responses: { registeredOfficeCompleteAddress: '1 Old Road, Pune' } };
  it('keeps the incorporation address until the INC-22 acknowledgement is uploaded', () => {
    const facts = companyFactsFromState({ 'pre-14': pre14, 'post-11': { status: 'in-progress', responses: { inc22NewAddress: '2 New Road, Pune' } } } as never);
    expect(facts.registeredOffice).toBe('1 Old Road, Pune');
  });
  it('uses the new address once INC-22 is filed', () => {
    const facts = companyFactsFromState({
      'pre-14': pre14,
      'post-11': { status: 'in-progress', responses: { inc22NewAddress: '2 New Road, Pune', inc22FiledAcknowledgement: 'e1/post-11/ack.pdf' } },
    } as never);
    expect(facts.registeredOffice).toBe('2 New Road, Pune');
  });
});
