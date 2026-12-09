import { describe, expect, it } from 'vitest';
import {
  extractAmount,
  extractChallanCin,
  extractDepositDate,
  extractEvidenceFacts,
  extractFiledDate,
  extractFromPdf,
  extractGstArn,
  extractTracesToken,
  extractTrrn,
  normaliseAmount,
  parseDocumentDate,
} from './extract';

/** Every number below is made up; none is a real client's. */

const TDS_CHALLAN = `
Challan Receipt
ITNS No. : 281
TAN : ABCD12345E
Name : EXAMPLE TRADING PRIVATE LIMITED
Assessment Year : 2027-28
Nature of Payment : 92B
Amount (in Rs.) : ₹ 1,23,456
Amount (in words) : Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only
CIN : 26050700012345ABCD
Mode of Payment : Net Banking
Bank Name : Example Bank
Bank Reference Number : 9876543210123456
Date of Deposit : 07-May-2026
BSR code : 0001234
Challan No : 12345
Tender Date : 06/05/2026
Tax Breakup Details (Amount In ₹)
A Tax ₹ 1,23,456
F Total (A+B+C+D+E) ₹ 1,23,456
`;

const GST_ACK = `
Form GSTR-3B
Acknowledgement
GSTIN 29ABCDE1234F1Z5
Return Period April 2026
ARN : AA290526000123X
Date of filing 20/05/2026
`;

const TDS_RETURN_ACK = `
Provisional Receipt
Form No. 24Q Quarter Q4 Financial Year 2025-26
Token Number : 123456789012345
Date : 28-05-2026
`;

const PF_CHALLAN = `
EMPLOYEES' PROVIDENT FUND ORGANISATION
COMBINED CHALLAN OF A/C NO. 01, 02, 10, 21 & 22
TRRN No : 1234567890123
Wage Month : APR-2026
Grand Total : 54,321
Payment Date : 12-MAY-26
`;

describe('dates and amounts', () => {
  it.each([
    ['07-May-2026', '2026-05-07'],
    ['7 May, 2026', '2026-05-07'],
    ['12-MAY-26', '2026-05-12'],
    ['07/05/2026', '2026-05-07'],
    ['07.05.26', '2026-05-07'],
    ['2026-05-07', '2026-05-07'],
    ['30 Sept 2026', '2026-09-30'],
  ])('reads %s', (raw, iso) => {
    expect(parseDocumentDate(raw)).toBe(iso);
  });

  it('refuses a day that does not exist', () => {
    expect(parseDocumentDate('31-06-2026')).toBeNull();
    expect(parseDocumentDate('31-Jun-2026')).toBeNull();
    expect(parseDocumentDate('Monday')).toBeNull();
  });

  it('normalises Indian amounts', () => {
    expect(normaliseAmount('1,23,456')).toBe('123456.00');
    expect(normaliseAmount('54321.5')).toBe('54321.50');
    expect(normaliseAmount('0')).toBeNull();
    expect(normaliseAmount('12a')).toBeNull();
  });
});

describe('income-tax challan', () => {
  it('builds the CIN from the BSR code, the deposit date and the serial', () => {
    expect(extractChallanCin(TDS_CHALLAN)).toEqual({ bsrCode: '0001234', depositDate: '2026-05-07', serial: '12345', cin: '00012340705202612345' });
  });

  it('reads the deposit date and the amount, not the amount in words', () => {
    expect(extractDepositDate(TDS_CHALLAN)).toBe('2026-05-07');
    expect(extractAmount(TDS_CHALLAN)).toBe('123456.00');
  });

  it('splits a 20-digit number labelled CIN, and never reads an unlabelled one', () => {
    expect(extractChallanCin('CIN: 00012340705202600042')).toEqual({ bsrCode: '0001234', depositDate: '2026-05-07', serial: '00042', cin: '00012340705202600042' });
    expect(extractChallanCin('Bank reference 00012340705202600042')).toBeNull();
    expect(extractChallanCin('CIN: 00012343113202600042')).toBeNull();
  });

  it('pads a short challan serial to five digits', () => {
    expect(extractChallanCin('BSR Code: 0001234\nDate of Deposit: 07/05/2026\nChallan Serial No. 42')?.serial).toBe('00042');
  });
});

describe('return acknowledgements', () => {
  it('reads a GST ARN, labelled or loose', () => {
    expect(extractGstArn(GST_ACK)).toBe('AA290526000123X');
    expect(extractGstArn('filed with reference AA290526000123X today')).toBe('AA290526000123X');
    expect(extractGstArn('AA291326000123X')).toBeNull();
    expect(extractGstArn('no reference here')).toBeNull();
  });

  it('reads a TRACES token', () => {
    expect(extractTracesToken(TDS_RETURN_ACK)).toBe('123456789012345');
    expect(extractTracesToken('Provisional Receipt No. 123456789012345')).toBe('123456789012345');
    expect(extractTracesToken('Token Number : 1234')).toBeNull();
  });

  it('reads a PF TRRN', () => {
    expect(extractTrrn(PF_CHALLAN)).toBe('1234567890123');
    expect(extractTrrn('Temporary Return Reference Number: 1234567890123')).toBe('1234567890123');
    expect(extractTrrn('TRRN 12345')).toBeNull();
  });
});

describe('filing dates', () => {
  it('reads a labelled filing date', () => {
    expect(extractFiledDate(GST_ACK)).toBe('2026-05-20');
    expect(extractFiledDate('Filed on : 11-Jun-2026')).toBe('2026-06-11');
    expect(extractFiledDate('Date of submission: 2026-07-15')).toBe('2026-07-15');
  });

  it('reads the bare Date line of a receipt, and nothing from a challan', () => {
    expect(extractFiledDate(TDS_RETURN_ACK)).toBe('2026-05-28');
    expect(extractFiledDate(TDS_CHALLAN)).toBeNull();
    expect(extractFiledDate(PF_CHALLAN)).toBeNull();
    expect(extractFiledDate('Invoice\nDate : 01-05-2026')).toBeNull();
  });
});

describe('extractEvidenceFacts', () => {
  it('collects every fact of a TDS challan', () => {
    expect(extractEvidenceFacts(TDS_CHALLAN)).toEqual({
      challanCin: { bsrCode: '0001234', depositDate: '2026-05-07', serial: '12345', cin: '00012340705202612345' },
      depositDate: '2026-05-07',
      amount: '123456.00',
    });
  });

  it('collects the PF challan facts', () => {
    expect(extractEvidenceFacts(PF_CHALLAN)).toEqual({ trrn: '1234567890123', depositDate: '2026-05-12', amount: '54321.00' });
  });

  it('collects the GST and TDS return facts', () => {
    expect(extractEvidenceFacts(GST_ACK)).toEqual({ arn: 'AA290526000123X', filedDate: '2026-05-20' });
    expect(extractEvidenceFacts(TDS_RETURN_ACK)).toEqual({ tracesToken: '123456789012345', filedDate: '2026-05-28' });
  });

  it('gives nothing for empty text, as from a scan', () => {
    expect(extractEvidenceFacts('   ')).toEqual({});
  });

  it('gives nothing for bytes that are not a PDF, without throwing', async () => {
    await expect(extractFromPdf(new TextEncoder().encode('not a pdf'))).resolves.toEqual({ facts: {}, pages: 0, textLength: 0 });
  });
});
