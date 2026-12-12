import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { hasCompanyRecord, normalizeCompanyResponse } from '@/lib/cin-lookup/normalize';
import { CIN_REGEX } from '@/lib/cin-lookup/validate';
import { falconApiKey, falconGet } from '@/lib/lookup/falcon';
import { FALCON_THROTTLED, takeFalconCall } from '@/lib/lookup/falcon-throttle';

const FALCON_COMPANY_URL = 'https://www.falconebiz.com/api/company_details';
const NOT_FOUND = 'No company found on MCA for this CIN. Check the number and try again.';

const bodySchema = z.object({
  cin: z.string().trim().toUpperCase().regex(CIN_REGEX, 'Invalid CIN'),
});

/**
 * MCA company master data for one CIN, through the FalconeBiz `company_details` API. The New
 * project form calls it to fill itself. The key never leaves the server; the browser only posts
 * the CIN. Answers are cached in Postgres for 24 hours, and each person's billed calls are capped
 * per hour (`takeFalconCall`).
 */
export async function POST(request: Request) {
  const auth = await requireAnyRole('super_admin', 'admin', 'manager', 'intern');
  if (auth.ok === false) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid CIN. Expected 21 characters, for example U12345KA2024PTC123456.' },
      { status: 400 },
    );
  }

  if (!falconApiKey()) {
    return NextResponse.json(
      { ok: false, error: 'MCA lookup is not configured. Set FALCON_API_KEY.' },
      { status: 503 },
    );
  }

  try {
    const { getCachedCinLookup } = await import('@/db/repositories/cin-lookup');
    const cached = await getCachedCinLookup(auth.ctx, body.cin);
    if (cached) {
      return NextResponse.json({ ok: true, data: cached.data, cached: true, fetchedAt: cached.fetchedAt.toISOString() });
    }
  } catch {
    // Cache miss, or the table is not migrated yet — fall through to the provider.
  }

  if (!(await takeFalconCall(auth.ctx.userId))) {
    return NextResponse.json({ ok: false, error: FALCON_THROTTLED }, { status: 429 });
  }

  const result = await falconGet({
    url: process.env.FALCON_COMPANY_API_URL ?? FALCON_COMPANY_URL,
    lookup: { Company: body.cin },
    notFound: NOT_FOUND,
  });
  if (result.ok === false) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  const data = normalizeCompanyResponse(result.raw, body.cin);
  if (!hasCompanyRecord(data)) {
    return NextResponse.json({ ok: false, error: NOT_FOUND }, { status: 404 });
  }

  try {
    const { saveCinLookup } = await import('@/db/repositories/cin-lookup');
    await saveCinLookup(auth.ctx, body.cin, data);
  } catch {
    // A cache write failure must not fail the lookup.
  }

  return NextResponse.json({ ok: true, data, cached: false, fetchedAt: new Date().toISOString() });
}
