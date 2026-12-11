import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { hasDirectorRecord, normalizeDinResponse } from '@/lib/din-lookup/normalize';
import { DIN_REGEX } from '@/lib/din-lookup/validate';
import { falconApiKey, falconGet } from '@/lib/lookup/falcon';
import { FALCON_THROTTLED, takeFalconCall } from '@/lib/lookup/falcon-throttle';

const FALCON_DIRECTOR_URL = 'https://www.falconebiz.com/api/director_details';
const NOT_FOUND = 'No director found on MCA for this DIN. Check the number and try again.';

const bodySchema = z.object({
  din: z.string().trim().regex(DIN_REGEX, 'Invalid DIN'),
  refresh: z.boolean().optional(),
});

/**
 * MCA director master data for one DIN, through the FalconeBiz `director_details` API.
 * The key never leaves the server; the browser only ever posts the DIN here. Answers are
 * cached in Postgres for 24 hours, and `refresh` goes past the cache to the provider.
 *
 * MCA publishes the DIN's status, approval date, DIR-3 KYC state and the companies and LLPs
 * the person is on. It does not publish PAN, date of birth, address or contact details, so
 * those still come from the client's own file.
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
      { ok: false, error: 'Invalid DIN. Expected exactly 8 digits.' },
      { status: 400 },
    );
  }

  // The key is the only thing that must be set. The domain falls back to the host the Suite
  // runs on, which is what the provider means by it (see falconDomain).
  if (!falconApiKey()) {
    return NextResponse.json(
      { ok: false, error: 'MCA lookup is not configured. Set FALCON_API_KEY.' },
      { status: 503 },
    );
  }

  if (!body.refresh) {
    try {
      const { getCachedDinLookup } = await import('@/db/repositories/din-lookup');
      const cached = await getCachedDinLookup(auth.ctx, body.din);
      if (cached) {
        return NextResponse.json({
          ok: true,
          data: cached.data,
          cached: true,
          source: cached.source,
          fetchedAt: cached.fetchedAt.toISOString(),
        });
      }
    } catch {
      // Cache miss, or the table is not migrated yet — fall through to the provider.
    }
  }

  if (!(await takeFalconCall(auth.ctx.userId))) {
    return NextResponse.json({ ok: false, error: FALCON_THROTTLED }, { status: 429 });
  }

  const result = await falconGet({
    url: process.env.FALCON_DIRECTOR_API_URL ?? FALCON_DIRECTOR_URL,
    lookup: { Din: body.din },
    notFound: NOT_FOUND,
  });
  if (result.ok === false) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  const data = normalizeDinResponse(result.raw, body.din);
  if (!hasDirectorRecord(data)) {
    return NextResponse.json({ ok: false, error: NOT_FOUND }, { status: 404 });
  }

  try {
    const { saveDinLookup } = await import('@/db/repositories/din-lookup');
    await saveDinLookup(auth.ctx, body.din, data, 'falcon');
  } catch {
    // A cache write failure must not fail the lookup.
  }

  return NextResponse.json({ ok: true, data, cached: false, source: 'falcon', fetchedAt: new Date().toISOString() });
}
