import { NextResponse } from 'next/server';
import { getUsdRates } from '@/db/repositories/mis';
import { denied, guardMis, misError, month, type RouteContext } from '../../../_respond';

/**
 * GET /api/mis/books/:id/fx?month=YYYY-MM — the INR-per-USD rates (month average and month end)
 * for the financial year to that month and the month before, so a viewer can see the MIS in US
 * dollars (src/lib/mis/currency.ts). A month with no stored rate is null.
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const m = month.parse(new URL(request.url).searchParams.get('month') ?? '');
    return NextResponse.json({ rates: await getUsdRates(guard.ctx, id, m) });
  } catch (e) {
    return misError(e);
  }
}
