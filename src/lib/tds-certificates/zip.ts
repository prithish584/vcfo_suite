import { inflateSync } from 'fflate';

/**
 * TDS certificates — opens the zip a person downloads from TRACES (owner, 14 Dec 2026). Pure: bytes
 * and an optional password in, the PDFs inside out.
 *
 * TRACES zips are often protected with a password. fflate opens plain zips only, so this reads the
 * zip's directory itself and decrypts the classic zip password scheme (PKWARE "ZipCrypto"), which is
 * what most tools, TRACES included, use. A zip locked with AES is refused with `aes_not_supported`;
 * the person can open it on their computer and upload the PDFs zipped again without a password.
 *
 * The password is used here, in memory, and never kept or logged.
 *
 * Only PDFs are taken out. Folders, the hidden files a Mac adds and anything else are listed in
 * `skipped` by name. The limits stop a small upload from unpacking into something huge.
 */

export type TdsZipErrorCode =
  | 'bad_zip'
  | 'empty_zip'
  | 'zip_too_large'
  | 'zip_too_many_files'
  | 'password_needed'
  | 'wrong_password'
  | 'aes_not_supported'
  | 'zip64_not_supported';

export class TdsZipError extends Error {
  constructor(readonly code: TdsZipErrorCode) {
    super(code);
  }
}

export const TDS_ZIP_ERROR_COPY: Record<TdsZipErrorCode, string> = {
  bad_zip: 'This file is not a zip that can be opened.',
  empty_zip: 'The zip holds no PDF certificates.',
  zip_too_large: 'The zip is too large once opened (over 200 MB).',
  zip_too_many_files: 'The zip holds more than 2,000 files.',
  password_needed: 'The zip has a password. Type the password and upload it again.',
  wrong_password: 'The password is not right for this zip.',
  aes_not_supported: 'This zip uses AES encryption, which VCFO cannot open. Open it on your computer and upload the PDFs in a zip without a password.',
  zip64_not_supported: 'This zip is in the very large (ZIP64) format, which VCFO cannot open.',
};

export const MAX_TDS_ZIP_FILES = 2000;
export const MAX_TDS_UNZIPPED_BYTES = 200 * 1024 * 1024;

export type TdsZipPdf = { fileName: string; bytes: Uint8Array };

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

const crcByte = (crc: number, b: number) => (CRC_TABLE[(crc ^ b) & 0xff]! ^ (crc >>> 8)) >>> 0;

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcByte(c, bytes[i]!);
  return (c ^ 0xffffffff) >>> 0;
}

/** The three keys of the classic zip password scheme. */
export class ZipCryptoKeys {
  k0 = 0x12345678;
  k1 = 0x23456789;
  k2 = 0x34567890;

  constructor(password: Uint8Array) {
    for (const b of password) this.update(b);
  }

  update(b: number) {
    this.k0 = crcByte(this.k0, b);
    this.k1 = (Math.imul((this.k1 + (this.k0 & 0xff)) >>> 0, 134775813) + 1) >>> 0;
    this.k2 = crcByte(this.k2, this.k1 >>> 24);
  }

  /** The next byte of the key stream. */
  stream(): number {
    const t = (this.k2 | 2) & 0xffff;
    return (Math.imul(t, t ^ 1) >>> 8) & 0xff;
  }

  decrypt(data: Uint8Array): Uint8Array {
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      const c = data[i]! ^ this.stream();
      this.update(c);
      out[i] = c;
    }
    return out;
  }
}

const isHidden = (path: string) => path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX' || part.startsWith('~$'));

function decodeName(bytes: Uint8Array, utf8: boolean): string {
  try {
    return new TextDecoder(utf8 ? 'utf-8' : 'latin1', { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('latin1').decode(bytes);
  }
}

/** True when the bytes start like a zip. */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** The PDFs inside a TRACES zip, each under its own file name (without the folder), in name order. */
export function pdfsInZip(input: Uint8Array, password?: string | null): { pdfs: TdsZipPdf[]; skipped: string[] } {
  if (!looksLikeZip(input)) throw new TdsZipError('bad_zip');
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);

  // The end of central directory record sits in the last 22 + 65535 bytes.
  let end = -1;
  for (let i = input.length - 22; i >= Math.max(0, input.length - 22 - 0xffff); i--) {
    if (u32(i) === SIG_END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new TdsZipError('bad_zip');
  const count = u16(end + 10);
  const dirOffset = u32(end + 16);
  if (count === 0xffff || dirOffset === 0xffffffff) throw new TdsZipError('zip64_not_supported');
  if (count > MAX_TDS_ZIP_FILES) throw new TdsZipError('zip_too_many_files');

  const pw = password ? new TextEncoder().encode(password) : null;
  const pdfs: TdsZipPdf[] = [];
  const skipped: string[] = [];
  let total = 0;
  let p = dirOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > input.length || u32(p) !== SIG_CENTRAL) throw new TdsZipError('bad_zip');
    const flags = u16(p + 8);
    const method = u16(p + 10);
    const modTime = u16(p + 12);
    const crc = u32(p + 16);
    const compSize = u32(p + 20);
    const size = u32(p + 24);
    const nameLen = u16(p + 28);
    const extraLen = u16(p + 30);
    const commentLen = u16(p + 32);
    const localOffset = u32(p + 42);
    const path = decodeName(input.subarray(p + 46, p + 46 + nameLen), (flags & 0x800) !== 0);
    p += 46 + nameLen + extraLen + commentLen;

    if (path.endsWith('/')) continue;
    const fileName = path.split('/').pop() ?? path;
    if (isHidden(path)) continue;
    if (!/\.pdf$/i.test(fileName)) {
      skipped.push(fileName);
      continue;
    }
    if (compSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) throw new TdsZipError('zip64_not_supported');
    total += size;
    if (total > MAX_TDS_UNZIPPED_BYTES) throw new TdsZipError('zip_too_large');

    if (localOffset + 30 > input.length || u32(localOffset) !== SIG_LOCAL) throw new TdsZipError('bad_zip');
    const start = localOffset + 30 + u16(localOffset + 26) + u16(localOffset + 28);
    if (start + compSize > input.length) throw new TdsZipError('bad_zip');
    let data = input.subarray(start, start + compSize);

    if (method === 99) throw new TdsZipError('aes_not_supported');
    if (flags & 0x1) {
      if (!pw) throw new TdsZipError('password_needed');
      if (data.length < 12) throw new TdsZipError('bad_zip');
      const keys = new ZipCryptoKeys(pw);
      const head = keys.decrypt(data.subarray(0, 12));
      // The last header byte repeats the high byte of the CRC (or of the time, with a data descriptor).
      const check = flags & 0x8 ? (modTime >>> 8) & 0xff : crc >>> 24;
      if (head[11] !== check) throw new TdsZipError('wrong_password');
      data = keys.decrypt(data.subarray(12));
    }

    let bytes: Uint8Array;
    try {
      if (method === 0) bytes = data;
      else if (method === 8) bytes = inflateSync(data, { out: new Uint8Array(size) });
      else throw new TdsZipError('bad_zip');
    } catch (e) {
      if (e instanceof TdsZipError) throw e;
      throw new TdsZipError(flags & 0x1 ? 'wrong_password' : 'bad_zip');
    }
    if (bytes.length !== size || crc32(bytes) !== crc) throw new TdsZipError(flags & 0x1 ? 'wrong_password' : 'bad_zip');
    pdfs.push({ fileName, bytes: method === 0 ? bytes.slice() : bytes });
  }
  if (pdfs.length === 0) throw new TdsZipError('empty_zip');
  pdfs.sort((a, b) => a.fileName.localeCompare(b.fileName));
  return { pdfs, skipped };
}
