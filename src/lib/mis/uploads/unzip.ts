import { unzipSync } from 'fflate';

/**
 * MIS — opens a zip a person uploaded in place of the Excel files themselves (owner, 3 Dec 2026:
 * the pay register and the timesheets are large, so they come zipped). Pure: bytes in, the Excel
 * files inside out.
 *
 * An .xlsx is itself a zip, so the two are told apart by what is inside: a workbook holds
 * `[Content_Types].xml`, a plain zip of files does not. Only Excel files (and CSV files, which a sales
 * export may be) are taken out; folders,
 * the hidden files a Mac adds, and anything else in the zip are ignored. A zip inside the zip is not
 * opened. The limits stop a small upload from unpacking into something huge.
 */

export class ZipImportError extends Error {
  constructor(readonly code: 'bad_zip' | 'empty_zip' | 'zip_too_large' | 'zip_too_many_files') {
    super(code);
  }
}

export type ZippedFile = { fileName: string; bytes: Uint8Array };

/**
 * How many Excel files a zip may hold, and how large they may be once opened, in total. Zoho Books
 * exports "Profit and Loss" one file per cost centre (client), so a month can be 30 files or more
 * (owner, 2 Dec 2026: a 29-file zip was refused at the old limit of 12).
 */
export const MAX_ZIP_FILES = 80;
export const MAX_UNZIPPED_BYTES = 80 * 1024 * 1024;

const isZipBytes = (b: Uint8Array) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const isExcelName = (name: string) => /\.(xlsx|xls|csv)$/i.test(name);
const isHidden = (path: string) => path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX' || part.startsWith('~$'));

/** True when the bytes are a plain zip of files and not a workbook. A file that is not a zip at all is false. */
export function isPlainZip(bytes: Uint8Array): boolean {
  if (!isZipBytes(bytes)) return false;
  let workbook = false;
  try {
    // The filter takes nothing out; it only looks at the names.
    unzipSync(bytes, {
      filter: (f) => {
        if (f.name === '[Content_Types].xml') workbook = true;
        return false;
      },
    });
  } catch {
    return false;
  }
  return !workbook;
}

/** The Excel files inside a zip, in name order, each under its own file name (without the folder). */
export function excelFilesInZip(bytes: Uint8Array): ZippedFile[] {
  if (!isZipBytes(bytes)) throw new ZipImportError('bad_zip');
  let count = 0;
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith('/') || isHidden(f.name) || !isExcelName(f.name)) return false;
        count++;
        total += f.originalSize;
        if (count > MAX_ZIP_FILES) throw new ZipImportError('zip_too_many_files');
        if (total > MAX_UNZIPPED_BYTES) throw new ZipImportError('zip_too_large');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ZipImportError) throw e;
    throw new ZipImportError('bad_zip');
  }
  const out = Object.entries(files)
    .map(([path, data]) => ({ fileName: path.split('/').pop() ?? path, bytes: data }))
    .sort((a, b) => a.fileName.localeCompare(b.fileName));
  if (out.length === 0) throw new ZipImportError('empty_zip');
  return out;
}
