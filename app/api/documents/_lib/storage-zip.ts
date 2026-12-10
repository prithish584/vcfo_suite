import 'server-only';
import { NextResponse } from 'next/server';
import { createUniqueNamer } from '@/lib/zip/entry-names';
import { standardDownloadName, standardNameFromFile } from '@/lib/files/download-name';
import { createZipStream, type ZipEntrySource } from '@/lib/zip/zip-writer';
import { contentDisposition, openObjectStream } from './object-response';

/**
 * One ZIP of stored files the caller was already allowed to read (the "Download all" of a
 * Documents block). The caller checks access; this only bounds the size and streams the files
 * from storage one by one, so the server holds one chunk at a time.
 */

/** At most 100 files or 250 MB in one "Download all". */
export const DOCUMENTS_ZIP_MAX_FILES = 100;
export const DOCUMENTS_ZIP_MAX_BYTES = 250 * 1024 * 1024;

export interface StoredZipFile {
  fileName: string;
  storageKey: string;
  sizeBytes: number | null;
  uploadedAt?: string | null;
}

/**
 * The archive as an attachment, or a JSON error: 404 when there is nothing to zip, 413 when the
 * files are over the bounds. Entry names follow GL-08 and are made unique.
 */
export function storageZipResponse(input: { label: string; companyName: string | null; files: StoredZipFile[] }): Response {
  const { files } = input;
  if (files.length === 0) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });
  const known = files.reduce((n, f) => n + (f.sizeBytes ?? 0), 0);
  if (files.length > DOCUMENTS_ZIP_MAX_FILES || known > DOCUMENTS_ZIP_MAX_BYTES) {
    return NextResponse.json({ ok: false, error: 'Too many files for one ZIP. Download them one by one.' }, { status: 413 });
  }
  const unique = createUniqueNamer();
  const entries: ZipEntrySource[] = files.map((f) => ({
    name: unique(standardNameFromFile(f.fileName, input.companyName)),
    modified: f.uploadedAt ? new Date(f.uploadedAt) : undefined,
    open: async () => (await openObjectStream(f.storageKey))?.body ?? null,
  }));
  const archiveName = standardDownloadName(input.label, input.companyName, 'zip');
  return new Response(createZipStream(entries, { maxBytes: DOCUMENTS_ZIP_MAX_BYTES }), {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': contentDisposition('attachment', archiveName),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
