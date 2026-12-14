import { describe, expect, it } from 'vitest';
import { candidatesFor } from '@/lib/ask/data-router/candidates';
import { guessDocType } from '@/lib/ask/data-router/read';
import { catalogEntry, targetsFor, writableUses } from './index';

/** The incorporation workflow facts a filing or approval answers (SRNs, dates, codes). */
const WORKFLOW_KEYS = [
  ['filing.name_application_srn', 'pre-4/acknowledgementNumber'],
  ['filing.name_approval_date', 'pre-5/nameApprovalDate'],
  ['filing.name_approval_expiry', 'pre-5/nameApprovalExpiryDate'],
  ['filing.spice_srn', 'pre-10/acknowledgementNumber'],
  ['filing.spice_agile_note', 'pre-10/spicePartBAndAgileFiledNotes'],
  ['filing.adt1_srn', 'post-2/acknowledgementNumber'],
  ['filing.auditor_name', 'post-2/auditorName'],
  ['filing.inc20a_srn', 'post-6/acknowledgementNumber'],
  ['filing.inc22_srn', 'post-11/inc22Srn'],
  ['filing.inc22_date', 'post-11/inc22FilingDate'],
  ['filing.fcgpr_srn', 'post-7/fcgprSrn'],
  ['filing.fcgpr_date', 'post-7/fcgprFilingDate'],
  ['filing.fcgpr_firc', 'post-7/fcgprFircNumber'],
  ['filing.mgt6_srn', 'post-8/mgt6Srn'],
  ['filing.mgt6_date', 'post-8/mgt6FilingDate'],
  ['company.pf_code', 'pre-12/pfCode'],
  ['company.esi_code', 'pre-12/esiCode'],
  ['company.approved_name', 'pre-5/approvedCompanyName'],
] as const;

describe('workflow fields in the catalog', () => {
  it.each(WORKFLOW_KEYS)('%s is a writable rule on %s that a filing record answers', (key, place) => {
    const entry = catalogEntry(key);
    expect(entry, key).toBeDefined();
    expect(writableUses(entry!).map((use) => `${use.ref}/${use.field}`)).toContain(place);
    expect(entry!.foundIn).toContain('filing_record');
    expect(entry!.extract).toBeTruthy();
  });

  it('keeps dates as dates, so they are read day first and stored as the screen stores them', () => {
    for (const key of ['filing.name_approval_date', 'filing.inc22_date', 'filing.fcgpr_remittance_date']) expect(catalogEntry(key)!.format).toBe('date');
  });

  it('asks a filing record for its SRNs and dates, and a DIN letter for each DIN', () => {
    const asked = targetsFor('filing_record').map((entry) => entry.key);
    expect(asked).toEqual(expect.arrayContaining(['filing.spice_srn', 'filing.name_approval_date', 'company.pf_code']));
    expect(targetsFor('din_letter').map((entry) => entry.key)).toContain('director.din');
  });

  it('settles a printed label on one field with no model', () => {
    const value = (label: string, text: string) => ({ label, value: text, page: 1, person: null, confidence: 1 });
    expect(candidatesFor(value('SRN of INC-20A', 'AB1234567'), null).exact?.key).toBe('filing.inc20a_srn');
    expect(candidatesFor(value('Name approval date', '12/03/2022'), null).exact?.key).toBe('filing.name_approval_date');
    expect(candidatesFor(value('ESIC registration number', '12000123450001001'), null).exact?.key).toBe('company.esi_code');
  });

  it('types an MCA acknowledgement or approval as a filing record, by its words or its file name', () => {
    expect(guessDocType('Service Request Number (SRN): AB1234567 has been generated', 'receipt.pdf')).toBe('filing_record');
    expect(guessDocType('The name has been approved and reserved for 20 days', 'mail.pdf')).toBe('filing_record');
    expect(guessDocType('', 'INC-20A challan.pdf')).toBe('filing_record');
    expect(guessDocType('', 'Name Approval Letter.pdf')).toBe('filing_record');
    expect(guessDocType('', 'Acme BR signed.pdf')).toBe('board_resolution');
  });
});

describe('slotlessFieldId', () => {
  it('turns a slot number into # and keeps the digits of a form name', async () => {
    const { slotlessFieldId } = await import('./rules');
    expect(slotlessFieldId('director2FirstName')).toBe('director#FirstName');
    expect(slotlessFieldId('otherInterest3Cin')).toBe('otherInterest#Cin');
    expect(slotlessFieldId('mgt4Srn')).toBe('mgt4Srn');
    expect(slotlessFieldId('inc22FilingDate')).toBe('inc22FilingDate');
  });
});
