import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';
import { MAX_BULK_ROWS } from '@/lib/onboarding/bulk/csv';
import { previewOnboardingCsv } from '@/lib/onboarding/bulk/run';

/** About 1 KB a row leaves room for the most rows one file may hold. */
const MAX_CSV_CHARS = 2_000_000;

const bodySchema = z.object({ csv: z.string().min(1, 'empty_file').max(MAX_CSV_CHARS, 'file_too_large') });

/**
 * POST /api/onboarding/bulk/preview: checks an onboarding CSV and says what each row becomes
 * (ready, draft, already in the app, or an error), without writing anything. Firm admins only.
 */
export async function POST(request: Request) {
  const guard = noDemo(await requireAdmin());
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    return NextResponse.json({ preview: await previewOnboardingCsv(guard.ctx, body.data.csv) });
  } catch (err) {
    const message = publicErrorMessage(err, 'preview_failed');
    if (message === 'too_many_rows') {
      return NextResponse.json({ error: `The file has more than ${MAX_BULK_ROWS} rows. Split it into smaller files.` }, { status: 400 });
    }
    return NextResponse.json({ error: message }, { status: message === 'not_permitted' ? 403 : 500 });
  }
}
