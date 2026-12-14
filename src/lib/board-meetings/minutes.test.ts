import { describe, expect, it } from 'vitest';
import PizZip from 'pizzip';
import { assertIncorpDocxWordXmlValid } from '@/lib/incorporation-docs/docx-validate';
import { buildMinutes, minutesText, resolutionLine, ENABLING_CLAUSE, type MinutesInput } from './minutes';
import { minutesDocx } from './minutes-docx';
import { simpleDocx } from './notice-docx';

const directors = [
  { id: 'd1', name: 'asha rao', din: '01234567', designation: 'Director' },
  { id: 'd2', name: 'Vikram Shah', din: '07654321', designation: 'Managing Director' },
  { id: 'd3', name: 'Neha Iyer', din: null, designation: 'Director' },
];

const base: MinutesInput = {
  companyName: 'Acme Private Limited',
  meetingNo: 'ACME/BM/2026-27/01',
  meetingType: 'first',
  meetingDate: '2026-12-20',
  meetingTime: '11:00',
  secondZone: null,
  mode: 'in_person',
  venue: '1 MG Road, Bengaluru',
  agenda: [
    { key: 'a', libraryId: 'BM-001', text: 'To elect / appoint the Chairperson of the Meeting', subs: [], fixed: 'top' },
    { key: 'b', libraryId: 'BM-003', text: 'To consider and grant leave of absence to Directors who are unable to attend the Meeting', subs: [], fixed: 'top' },
    { key: 'c', libraryId: 'BM-002', text: 'To ascertain and confirm the presence of the requisite quorum for the Meeting', subs: [], fixed: 'top' },
    { key: 'd', libraryId: 'BM-012', text: 'To consider and approve the opening of a current account with HDFC Bank', subs: ['Authorised signatories', 'Mode of operation'] },
    { key: 'e', libraryId: 'BM-008', text: 'To take note of the disclosures of interest received from the Directors in Form MBP-1', subs: [] },
    { key: 'f', libraryId: null, text: 'Fixing the registered office signage', subs: [] },
    { key: 'g', libraryId: 'BM-011', text: 'To consider any other item of business with the permission of the Chairperson', subs: [], fixed: 'end' },
  ],
  directors,
  replies: [
    { directorId: 'd1', name: 'Asha Rao', din: '01234567', reply: 'yes' },
    { directorId: 'd2', name: 'Vikram Shah', din: '07654321', reply: 'yes' },
    { directorId: 'd3', name: 'Neha Iyer', din: null, reply: 'no' },
  ],
  chairDirectorId: 'd2',
};

describe('buildMinutes', () => {
  it('writes the title, attendance, chair, leave and quorum from the meeting', () => {
    const doc = buildMinutes(base);
    expect(doc.title).toBe(
      'MINUTES OF THE FIRST MEETING OF THE BOARD OF DIRECTORS OF ACME PRIVATE LIMITED HELD ON SUNDAY, 20TH DECEMBER 2026 AT 11:00 A.M. IST AT 1 MG ROAD, BENGALURU',
    );
    expect(doc.present.map((p) => p.line)).toEqual(['Asha Rao, Director (DIN: 01234567)', 'Vikram Shah, Managing Director (DIN: 07654321)']);
    expect(doc.absent.map((p) => p.name)).toEqual(['Neha Iyer']);
    expect(doc.items[0]!.record[0]).toBe('The Directors present unanimously elected Vikram Shah as the Chairperson of the Meeting. Vikram Shah took the Chair.');
    expect(doc.items[1]!.record[0]).toBe('Leave of absence was granted to Neha Iyer, who had requested it.');
    expect(doc.items[2]!.record[0]).toContain('requisite quorum of 2 Directors');
    expect(doc.items[2]!.record[0]).not.toContain('[Check');
    expect(doc.signature).toEqual(['Chairperson', 'Vikram Shah', 'Date of signing: [date]', 'Place: [place]']);
  });

  it('takes every agenda item picked from the library, with its sub-points, in order', () => {
    const doc = buildMinutes(base);
    expect(doc.items.map((i) => i.n)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    const bank = doc.items[3]!;
    expect(bank.heading).toBe('To consider and approve the opening of a current account with HDFC Bank.');
    expect(bank.subs).toEqual([
      { n: '4.1', text: 'Authorised signatories' },
      { n: '4.2', text: 'Mode of operation' },
    ]);
    expect(bank.resolution).toEqual(['RESOLVED THAT the Board hereby approves the opening of a current account with HDFC Bank.', ENABLING_CLAUSE]);
    expect(doc.items[4]!.record).toEqual(['The Board took note of the same.']);
    expect(doc.items[4]!.resolution).toEqual([]);
    expect(doc.items[5]!.resolution[0]).toBe('RESOLVED THAT [wording of the resolution on: Fixing the registered office signage].');
    expect(doc.items[6]!.record).toEqual(['No other business was taken up.']);
  });

  it('marks directors with no reply for the lead to confirm', () => {
    const doc = buildMinutes({ ...base, replies: base.replies.map((r) => ({ ...r, reply: null })), chairDirectorId: null });
    expect(doc.present.every((p) => p.confirm && p.line.endsWith('[confirm attendance]'))).toBe(true);
    expect(doc.items[1]!.record[0]).toContain('[names of the Directors who did not attend');
    expect(doc.items[2]!.record[0]).toContain('[Check: 0 of the Directors are recorded as present.]');
  });

  it('uses a field for the chairperson when nobody is recorded as present', () => {
    const doc = buildMinutes({ ...base, replies: [], chairDirectorId: null, meetingType: 'quarterly' });
    expect(doc.title.startsWith('MINUTES OF THE MEETING OF THE BOARD')).toBe(true);
    expect(doc.items[0]!.record[0]).toBe('[name of the Chairperson] took the Chair and presided over the Meeting.');
  });

  it('words the place for a meeting held through video conferencing', () => {
    const doc = buildMinutes({ ...base, mode: 'vc' });
    expect(doc.title).toContain('THROUGH VIDEO CONFERENCING ("VC"), DEEMED TO BE HELD AT THE REGISTERED OFFICE');
    expect(minutesText(doc)).toContain('VENUE/MODE: Through Video Conferencing');
  });
});

describe('resolutionLine', () => {
  it('turns an approval item into the first line of the resolution', () => {
    expect(resolutionLine('To appoint M/s ABC & Co. as the first Statutory Auditors of the Company.')).toBe(
      'RESOLVED THAT the Board hereby appoints M/s ABC & Co. as the first Statutory Auditors of the Company.',
    );
    expect(resolutionLine('To consider and if thought fit, ratify the incorporation expenses')).toBe('RESOLVED THAT the Board hereby ratifies the incorporation expenses.');
  });
});

describe('minutesDocx', () => {
  const wordLetterhead = () => simpleDocx([{ text: 'body' }], { header: [{ text: 'LETTERHEAD FROM WORD' }] });

  it('prints the minutes on the uploaded Word letterhead and keeps the company footer', () => {
    const file = minutesDocx(buildMinutes(base), ['ACME PRIVATE LIMITED', 'CIN: U12345KA2026PTC000001'], { data: new Uint8Array(wordLetterhead()), kind: 'docx' });
    expect(() => assertIncorpDocxWordXmlValid(file)).not.toThrow();
    const zip = new PizZip(file);
    expect(zip.file('word/header1.xml')!.asText()).toContain('LETTERHEAD FROM WORD');
    expect(zip.file('word/footer1.xml')!.asText()).toContain('U12345KA2026PTC000001');
    const body = zip.file('word/document.xml')!.asText();
    expect(body).toContain('MINUTES OF THE FIRST MEETING');
    expect(body).toContain('opening of a current account with HDFC Bank');
    expect(body).toContain('Mode of operation');
    expect(body).toContain('Vikram Shah, Managing Director (DIN: 07654321)');
  });

  it('uses the company name line when there is no letterhead', () => {
    const zip = new PizZip(minutesDocx(buildMinutes(base), ['ACME PRIVATE LIMITED'], null));
    expect(zip.file('word/header1.xml')!.asText()).toContain('ACME PRIVATE LIMITED');
  });
});
