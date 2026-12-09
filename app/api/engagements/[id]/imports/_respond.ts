import { NextResponse } from 'next/server';
import { TrackerImportError } from '@/db/repositories/compliance-imports';
import { publicErrorMessage } from '@/lib/api-error';
import { TrackerSourceError } from '@/lib/onboarding/import/sharepoint';

/** The staff roles that reach the tracker import; the repository narrows by project and by action. */
export const IMPORT_STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

/**
 * Maps a tracker import error to a response. The import's own refusals carry their status and a
 * sentence the page shows as it is; anything else is logged and answered with a code.
 */
export function importErrorResponse(err: unknown, code: string) {
  if (err instanceof TrackerImportError || err instanceof TrackerSourceError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const message = publicErrorMessage(err, code);
  const status = message === 'not_found' ? 404 : message === 'not_permitted' ? 403 : message === code ? 500 : 400;
  return NextResponse.json({ error: message }, { status });
}
