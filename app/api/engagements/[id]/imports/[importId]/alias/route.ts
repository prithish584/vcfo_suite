import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { saveImportAlias } from '@/db/repositories/compliance-imports';
import { IMPORT_STAFF, importErrorResponse } from '../../_respond';

type RouteContext = { params: Promise<{ id: string; importId: string }> };

const aliasSchema = z.object({
  act: z.string().max(300),
  form: z.string().max(300),
  target: z.enum(['obligation', 'activity', 'ignore']),
  obligationId: z.string().trim().max(100).nullish(),
  activityKey: z.string().trim().max(50).nullish(),
  /** `pair` maps this act and form; `act` maps every form under the act. */
  scope: z.enum(['pair', 'act']).optional(),
});

/**
 * POST /api/engagements/:id/imports/:importId/alias: saves a firm mapping for an unmapped tracker
 * row (this act and form is this filing, this activity, or nothing to import), then checks this
 * preview again. Admins and managers only, because the mapping answers for every client.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...IMPORT_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id, importId }] = await Promise.all([parseJsonBody(request, aliasSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    const result = await saveImportAlias(guard.ctx, body.data, { engagementId: id, importId });
    return NextResponse.json(result);
  } catch (err) {
    return importErrorResponse(err, 'alias_save_failed');
  }
}
