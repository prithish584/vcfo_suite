import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';
import { MAX_CHUNK_ROWS, createOnboardingChunk } from '@/lib/onboarding/bulk/run';

/** A chunk builds each project's calendar inline, so it may take a while. */
export const maxDuration = 300;

const bodySchema = z.object({
  csv: z.string().min(1, 'empty_file').max(2_000_000, 'file_too_large'),
  rows: z.array(z.number().int().positive()).min(1, 'no_rows').max(MAX_CHUNK_ROWS, 'too_many_rows'),
});

/**
 * POST /api/onboarding/bulk: creates a few rows of an onboarding CSV (client onboarding M5). The
 * page sends the ready rows a few at a time. Each call checks its rows again first, so a row that
 * is no longer ready, or was created by an earlier call, is skipped with its reason. Nothing is
 * sent to the client: no welcome email, no WhatsApp. Firm admins only.
 */
export async function POST(request: Request) {
  const guard = noDemo(await requireAdmin());
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    const results = await createOnboardingChunk(guard.ctx, body.data.csv, [...new Set(body.data.rows)]);
    return NextResponse.json({ results });
  } catch (err) {
    const message = publicErrorMessage(err, 'bulk_create_failed');
    const status = message === 'not_permitted' ? 403 : message === 'missing_columns' || message === 'too_many_rows' ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
