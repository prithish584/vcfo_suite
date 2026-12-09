import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { createTrackerImport } from '@/db/repositories/compliance-imports';
import { downloadTrackerFile, listTrackerCandidates } from '@/lib/onboarding/import/sharepoint';
import { IMPORT_STAFF, importErrorResponse } from '../_respond';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/engagements/:id/imports/sharepoint: the Excel files in the project's "Statutory
 * Payments & Filings" folder in SharePoint, trackers first, read with the person's own Microsoft
 * 365 connection. Reads only.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...IMPORT_STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  try {
    return NextResponse.json(await listTrackerCandidates(guard.ctx, id));
  } catch (err) {
    return importErrorResponse(err, 'sharepoint_list_failed');
  }
}

const pickSchema = z.object({
  driveId: z.string().trim().min(1).max(200),
  itemId: z.string().trim().min(1).max(200),
});

/**
 * POST /api/engagements/:id/imports/sharepoint: `{ driveId, itemId }` of a tracker the person
 * picked. Downloads it into memory (a SharePoint read; nothing is written there or to disk), reads
 * it and stores a preview, as an upload from the computer does.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...IMPORT_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, pickSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    const file = await downloadTrackerFile(guard.ctx, id, body.data);
    const view = await createTrackerImport(guard.ctx, id, file);
    return NextResponse.json({ import: view });
  } catch (err) {
    return importErrorResponse(err, 'import_failed');
  }
}
