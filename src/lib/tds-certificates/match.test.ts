import { describe, expect, it } from 'vitest';
import { certificateEmail, isTdsCertificateObligation, matchCertificate, normalizeEmail, normalizePan, pansInFileName } from './match';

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
  it('knows the two obligations', () => {
    expect(isTdsCertificateObligation('it-form-16')).toBe(true);
    expect(isTdsCertificateObligation('it-tds-cert-16a')).toBe(true);
    expect(isTdsCertificateObligation('it-tds-26q')).toBe(false);
  });
  it('writes the email and escapes names', () => {
    const mail = certificateEmail({ formName: 'Form 16A', recipientName: 'A <b>', companyName: 'Acme', periodLabel: 'Q2 FY 2026-27', senderName: 'Farhath' });
    expect(mail.subject).toBe('Form 16A for Q2 FY 2026-27 from Acme');
    expect(mail.html).toContain('A &lt;b&gt;');
    expect(mail.text).toContain('issued by Acme');
  });
});
