import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_COPY_LIMIT_BYTES,
  chooseFiledDate,
  crawlOutcomeOf,
  detailsFromEvidence,
  isPaymentObligation,
  mimeOfName,
  proofKindOf,
  webUrlWithoutIdentity,
  type EvidenceDateFile,
} from './apply';
import { classifyEvidence } from './classify';

/** The pure rules of the evidence apply. Every number below is made up. */

const TODAY = '2026-12-09';
const MB = 1024 * 1024;

const proposedClassification = {
  kind: 'challan' as const,
  copy: true,
  obligationId: 'it-tds-payment',
  periodKey: 'it-tds-payment|m|2026-04',
  beforeTrackFrom: false,
  notes: [] as string[],
};

const file = (id: string, kind: EvidenceDateFile['kind'], facts: EvidenceDateFile['facts']): EvidenceDateFile => ({ id, name: `${id}.pdf`, kind, facts });

describe('crawlOutcomeOf', () => {
  it('proposes a file of 15 MB and lists one byte more as too large', () => {
    expect(EVIDENCE_COPY_LIMIT_BYTES).toBe(15 * MB);
    expect(crawlOutcomeOf(proposedClassification, 15 * MB).outcome).toBe('proposed');
    const big = crawlOutcomeOf(proposedClassification, 15 * MB + 1);
    expect(big.outcome).toBe('too_large');
    expect(big.message).toMatch(/15\.0 MB, over the 15 MB limit/);
  });

  it('skips workings and months before the track-from month, and leaves unplaced files unmapped', () => {
    expect(crawlOutcomeOf({ ...proposedClassification, kind: 'working', copy: false }, 1000).outcome).toBe('skipped');
    expect(crawlOutcomeOf({ ...proposedClassification, beforeTrackFrom: true }, 1000).outcome).toBe('skipped');
    const unmapped = crawlOutcomeOf({ ...proposedClassification, obligationId: null, periodKey: null, notes: ['No rule says which filing this file is for.'] }, 1000);
    expect(unmapped).toEqual({ outcome: 'unmapped', message: 'No rule says which filing this file is for.' });
  });

  it('works with the real classifier on the WebPT folder layout', () => {
    const challan = classifyEvidence({ path: 'TDS & TCS/5. FY 2026-27/1.April/Challan 281.pdf' }, { trackFrom: '2026-04-01' });
    expect(crawlOutcomeOf(challan, 200_000).outcome).toBe('proposed');
    expect(crawlOutcomeOf(challan, 16 * MB).outcome).toBe('too_large');
    const working = classifyEvidence({ path: 'GST/GSTR 3B/5. FY 2026-27/1.April/GST as per Books.xlsx' }, { trackFrom: '2026-04-01' });
    expect(crawlOutcomeOf(working, 20 * MB).outcome).toBe('skipped');
  });
});

describe('crawlOutcomeOf: payroll files', () => {
  const at = (path: string) => classifyEvidence({ path }, { trackFrom: '2026-04-01' });

  it('proposes an NPS proof for its filing and says it also goes to the vault', () => {
    const out = crawlOutcomeOf(at('NPS/5. FY 2026-27/1.April/NPS challan.pdf'), 1000);
    expect(out.outcome).toBe('proposed');
    expect(out.routeOnly).toBeUndefined();
    expect(out.message).toContain('Also: File in the documents vault under NPS, for staff only.');
  });

  it('proposes a PF working, a paysheet and insurance on their own, with no filing', () => {
    const working = crawlOutcomeOf(at('PF/5. FY 2026-27/1.April/PF summary.xlsx'), 1000);
    expect(working).toMatchObject({ outcome: 'proposed', routeOnly: true });
    expect(working.message).toMatch(/^File in the documents vault under Payroll workings/);
    const sheet = crawlOutcomeOf(at('Paysheet/5. FY 2026-27/1.April/Paysheet.xlsx'), 1000);
    expect(sheet).toMatchObject({ outcome: 'proposed', routeOnly: true });
    expect(sheet.message).toMatch(/^File as the paysheet of April 2026 in the labour registers\./);
    expect(crawlOutcomeOf(at('Insurance/GMC policy.pdf'), 1000)).toMatchObject({ outcome: 'proposed', routeOnly: true });
  });

  it('holds a paysheet with no month, and lists a large payroll file as too large', () => {
    expect(crawlOutcomeOf({ ...at('Paysheet/Paysheet.xlsx'), routes: [{ to: 'registers', month: null }] }, 1000)).toMatchObject({ outcome: 'held', routeOnly: true });
    expect(crawlOutcomeOf(at('Insurance/GMC policy.pdf'), 16 * MB)).toMatchObject({ outcome: 'too_large', routeOnly: true });
  });
});

describe('chooseFiledDate', () => {
  it('files a payment on the day its challan was paid, the last challan winning', () => {
    expect(isPaymentObligation('it-tds-payment')).toBe(true);
    const choice = chooseFiledDate(
      'it-tds-payment',
      [file('a', 'challan', { depositDate: '2026-05-05' }), file('b', 'challan', { depositDate: '2026-05-07' })],
      { today: TODAY, periodStart: '2026-04-01' },
    );
    expect(choice).toMatchObject({ date: '2026-05-07', fileId: 'b' });
    expect(choice?.notes.join(' ')).toMatch(/5 May 2026/);
  });

  it('files a return on its acknowledgement date, never on a challan payment date', () => {
    expect(isPaymentObligation('gst-gstr-3b')).toBe(false);
    const onlyChallan = chooseFiledDate('gst-gstr-3b', [file('pmt', 'challan', { depositDate: '2026-05-18' })], { today: TODAY, periodStart: '2026-04-01' });
    expect(onlyChallan).toBeNull();
    const withAck = chooseFiledDate(
      'gst-gstr-3b',
      [file('pmt', 'challan', { depositDate: '2026-05-18' }), file('ack', 'acknowledgement', { arn: 'AA360526000123X', filedDate: '2026-05-20' })],
      { today: TODAY, periodStart: '2026-04-01' },
    );
    expect(withAck).toMatchObject({ date: '2026-05-20', fileId: 'ack' });
  });

  it('takes the first acknowledgement of a return, as a later one is a revision', () => {
    const choice = chooseFiledDate(
      'it-tds-24q',
      [file('rev', 'acknowledgement', { filedDate: '2026-08-02' }), file('orig', 'acknowledgement', { filedDate: '2026-07-28' })],
      { today: TODAY, periodStart: '2026-04-01' },
    );
    expect(choice).toMatchObject({ date: '2026-07-28', fileId: 'orig' });
  });

  it('never uses a future date or one before the period starts', () => {
    const choice = chooseFiledDate(
      'it-tds-payment',
      [file('future', 'challan', { depositDate: '2027-01-07' }), file('early', 'challan', { depositDate: '2026-03-07' })],
      { today: TODAY, periodStart: '2026-04-01' },
    );
    expect(choice).toBeNull();
  });
});

describe('detailsFromEvidence', () => {
  it('takes the strongest reference and totals distinct challans', () => {
    const files = [
      { kind: 'challan' as const, facts: { challanCin: { bsrCode: '0001234', depositDate: '2026-05-07', serial: '00001', cin: '00012340705202600001' }, amount: '1000.00' } },
      { kind: 'challan' as const, facts: { challanCin: { bsrCode: '0001234', depositDate: '2026-05-07', serial: '00002', cin: '00012340705202600002' }, amount: '250.50' } },
      // The first challan saved a second time counts once.
      { kind: 'challan' as const, facts: { challanCin: { bsrCode: '0001234', depositDate: '2026-05-07', serial: '00001', cin: '00012340705202600001' }, amount: '1000.00' } },
    ];
    expect(detailsFromEvidence(files, null)).toEqual({ acknowledgementNo: '00012340705202600001', amountPaid: '1250.50' });
    expect(detailsFromEvidence([...files, { kind: 'acknowledgement', facts: { arn: 'AA360526000123X' } }], null).acknowledgementNo).toBe('AA360526000123X');
  });

  it('never overwrites a reference or an amount already saved', () => {
    const files = [{ kind: 'acknowledgement' as const, facts: { arn: 'AA360526000123X', amount: '500' } }];
    expect(detailsFromEvidence(files, { acknowledgementNo: 'TYPED-BY-HAND', amountPaid: '400.00' })).toEqual({});
    expect(detailsFromEvidence(files, { acknowledgementNo: ' ', amountPaid: null })).toEqual({ acknowledgementNo: 'AA360526000123X', amountPaid: '500.00' });
  });
});

describe('small rules', () => {
  it('keeps a SharePoint address only when it holds no identity number', () => {
    expect(webUrlWithoutIdentity('https://x.sharepoint.com/sites/f/Clients/Webpt/TDS/Challan%20281.pdf')).toBe('https://x.sharepoint.com/sites/f/Clients/Webpt/TDS/Challan%20281.pdf');
    expect(webUrlWithoutIdentity('https://x.sharepoint.com/sites/f/GST/GSTR3B_36ABCDE1234F1Z5_042026.pdf')).toBeNull();
    expect(webUrlWithoutIdentity('https://x.sharepoint.com/sites/f/TDS/ABCD12345E%20challan.pdf')).toBeNull();
    expect(webUrlWithoutIdentity('https://x.sharepoint.com/sites/f/PF/1234%205678%209012.pdf')).toBeNull();
    expect(webUrlWithoutIdentity(null)).toBeNull();
  });

  it('maps kinds and types for the proof store', () => {
    expect(proofKindOf('challan')).toBe('challan');
    expect(proofKindOf('acknowledgement')).toBe('acknowledgement');
    expect(proofKindOf('return')).toBe('other');
    expect(mimeOfName('ack.PDF')).toBe('application/pdf');
    expect(mimeOfName('photo.jpeg')).toBe('image/jpeg');
    expect(mimeOfName('unknown.bin')).toBe('application/octet-stream');
  });
});
