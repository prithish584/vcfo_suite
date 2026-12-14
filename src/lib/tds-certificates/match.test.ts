import { describe, expect, it } from 'vitest';
import { certificateEmail, fyOf, matchCertificate, normalizeEmail, normalizeFy, normalizePan, normalizeQuarter, pansInFileName, periodLabel, quarterInFileName, recentFys } from './match';

const recipients = [
  { id: 'r1', pan: 'ABCDE1234F', name: 'Asha Rao', email: 'asha@example.com', autoShare: true },
  { id: 'r2', pan: 'PQRSX5678K', name: 'Vendor Two', email: 'not an email', autoShare: true },
];

describe('pansInFileName', () => {
  it('reads a TRACES style name', () => {
    expect(pansInFileName('ABCDE1234F_Q2_2026-27.pdf')).toEqual(['ABCDE1234F']);
  });
  it('reads lower case and ignores the extension', () => {
    expect(pansInFileName('form16a-abcde1234f.pdf')).toEqual(['ABCDE1234F']);
  });
  it('does not read a PAN glued to other letters or digits', () => {
    expect(pansInFileName('XABCDE1234F.pdf')).toEqual([]);
    expect(pansInFileName('ABCDE1234F9.pdf')).toEqual([]);
  });
  it('lists each different PAN once', () => {
    expect(pansInFileName('ABCDE1234F ABCDE1234F PQRSX5678K.pdf')).toEqual(['ABCDE1234F', 'PQRSX5678K']);
  });
});

describe('matchCertificate', () => {
  it('matches by PAN', () => {
    const m = matchCertificate('ABCDE1234F_Q2.pdf', recipients);
    expect(m.status).toBe('matched');
    expect(m.status === 'matched' && m.recipient.id).toBe('r1');
  });
  it('holds a file with no PAN', () => {
    expect(matchCertificate('Form16A Asha Rao.pdf', recipients)).toEqual({ status: 'held', pan: null, reason: 'no_pan' });
  });
  it('holds a file with two PANs', () => {
    expect(matchCertificate('ABCDE1234F-PQRSX5678K.pdf', recipients)).toMatchObject({ status: 'held', reason: 'several_pans' });
  });
  it('holds a PAN nobody has', () => {
    expect(matchCertificate('ZZZZZ9999Z.pdf', recipients)).toEqual({ status: 'held', pan: 'ZZZZZ9999Z', reason: 'no_recipient' });
  });
  it('uses a PAN set by staff over the file name', () => {
    expect(matchCertificate('Form16A Asha Rao.pdf', recipients, 'abcde1234f')).toMatchObject({ status: 'matched', pan: 'ABCDE1234F' });
    expect(matchCertificate('ABCDE1234F-PQRSX5678K.pdf', recipients, 'ABCDE1234F')).toMatchObject({ status: 'matched' });
  });
  it('holds a recipient with a bad email', () => {
    expect(matchCertificate('PQRSX5678K.pdf', recipients)).toMatchObject({ status: 'held', reason: 'bad_email' });
  });
});

describe('helpers', () => {
  it('normalizes PAN and email', () => {
    expect(normalizePan(' abcde1234f ')).toBe('ABCDE1234F');
    expect(normalizePan('ABCDE12345')).toBeNull();
    expect(normalizeEmail(' A@B.co ')).toBe('a@b.co');
    expect(normalizeEmail('a@b')).toBeNull();
  });
  it('reads the financial year and quarter', () => {
    expect(normalizeFy('2026-27')).toBe('2026-27');
    expect(normalizeFy('2026-28')).toBeNull();
    expect(normalizeFy('1999-00')).toBeNull();
    expect(fyOf(new Date(2026, 2, 31))).toBe('2025-26');
    expect(fyOf(new Date(2026, 3, 1))).toBe('2026-27');
    expect(recentFys(2, new Date(2026, 11, 14))).toEqual(['2026-27', '2025-26']);
    expect(normalizeQuarter('16A', 'q2')).toBe('Q2');
    expect(normalizeQuarter('16A', '')).toBeNull();
    expect(normalizeQuarter('16', 'Q2')).toBe('');
    expect(periodLabel('2026-27', 'Q2')).toBe('Q2 FY 2026-27');
    expect(periodLabel('2026-27', '')).toBe('FY 2026-27');
    expect(quarterInFileName('ABCDE1234F_Q3_2026-27.pdf')).toBe('Q3');
    expect(quarterInFileName('ABCDE1234F.pdf')).toBeNull();
  });
  it('writes the email and escapes names', () => {
    const mail = certificateEmail({ formName: 'Form 16A', recipientName: 'A <b>', companyName: 'Acme', periodLabel: 'Q2 FY 2026-27', senderName: 'Farhath' });
    expect(mail.subject).toBe('Form 16A for Q2 FY 2026-27 from Acme');
    expect(mail.html).toContain('A &lt;b&gt;');
    expect(mail.text).toContain('issued by Acme');
  });
});
