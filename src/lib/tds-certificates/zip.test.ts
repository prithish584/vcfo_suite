import { describe, expect, it } from 'vitest';
import { deflateSync, zipSync } from 'fflate';
import { crc32, pdfsInZip, TdsZipError, ZipCryptoKeys } from './zip';

const enc = (s: string) => new TextEncoder().encode(s);

/** A one-file zip written by hand, optionally deflated and locked with the classic zip password scheme. */
function handZip(files: Array<{ name: string; data: Uint8Array; password?: string; deflate?: boolean; aes?: boolean }>): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc(f.name);
    const crc = crc32(f.data);
    let body = f.deflate ? deflateSync(f.data) : f.data;
    let flags = 0x800;
    if (f.password) {
      flags |= 1;
      const keys = new ZipCryptoKeys(enc(f.password));
      const head = new Uint8Array(12);
      head[11] = crc >>> 24;
      const out = new Uint8Array(12 + body.length);
      const plain = new Uint8Array(12 + body.length);
      plain.set(head, 0);
      plain.set(body, 12);
      for (let i = 0; i < plain.length; i++) {
        const c = plain[i]!;
        out[i] = c ^ keys.stream();
        keys.update(c);
      }
      body = out;
    }
    const method = f.aes ? 99 : f.deflate ? 8 : 0;
    const local = new Uint8Array(30 + name.length + body.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(body, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const dirSize = centrals.reduce((n, c) => n + c.length, 0);
  const endRec = new Uint8Array(22);
  const ev = new DataView(endRec.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, dirSize, true);
  ev.setUint32(16, offset, true);
  const all = [...locals, ...centrals, endRec];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of all) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

const pdf = (s: string) => enc(`%PDF-1.4 ${s}`);
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof TdsZipError ? e.code : 'other';
  }
  return 'none';
};

describe('pdfsInZip', () => {
  it('takes the PDFs out of a plain zip and lists the rest', () => {
    const zip = zipSync({ 'certs/PQRSX5678K_Q2.pdf': pdf('b'), 'certs/ABCDE1234F_Q2.pdf': pdf('a'), 'readme.txt': enc('hi'), '__MACOSX/._x.pdf': enc('x') });
    const { pdfs, skipped } = pdfsInZip(zip);
    expect(pdfs.map((p) => p.fileName)).toEqual(['ABCDE1234F_Q2.pdf', 'PQRSX5678K_Q2.pdf']);
    expect(new TextDecoder().decode(pdfs[0]!.bytes)).toBe('%PDF-1.4 a');
    expect(skipped).toEqual(['readme.txt']);
  });

  it('opens a zip locked with a password, stored or deflated', () => {
    const zip = handZip([
      { name: 'ABCDE1234F_Q2.pdf', data: pdf('one'), password: 'TAN1234' },
      { name: 'PQRSX5678K_Q2.pdf', data: pdf('two two two two'), password: 'TAN1234', deflate: true },
    ]);
    const { pdfs } = pdfsInZip(zip, 'TAN1234');
    expect(pdfs.map((p) => new TextDecoder().decode(p.bytes))).toEqual(['%PDF-1.4 one', '%PDF-1.4 two two two two']);
  });

  it('asks for the password, and refuses a wrong one', () => {
    const zip = handZip([{ name: 'A.pdf', data: pdf('one'), password: 'right' }]);
    expect(code(() => pdfsInZip(zip))).toBe('password_needed');
    expect(code(() => pdfsInZip(zip, 'wrong'))).toBe('wrong_password');
  });

  it('refuses AES, a zip with no PDF and a file that is not a zip', () => {
    expect(code(() => pdfsInZip(handZip([{ name: 'A.pdf', data: pdf('x'), aes: true }])))).toBe('aes_not_supported');
    expect(code(() => pdfsInZip(zipSync({ 'a.txt': enc('x') })))).toBe('empty_zip');
    expect(code(() => pdfsInZip(enc('not a zip')))).toBe('bad_zip');
  });
});
