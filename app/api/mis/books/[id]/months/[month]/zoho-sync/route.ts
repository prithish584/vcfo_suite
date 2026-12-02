import { NextResponse } from 'next/server';
import { z } from 'zod';
import { syncMisFromZoho } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, type RouteContext } from '../../../../../_respond';

/**
 * POST /api/mis/books/:id/months/:month/zoho-sync { what: 'sales' | 'tb' } — "Sync from Zoho".
 * `sales` reads the month's invoices from the book's Zoho Books organisation and stages the revenue
 * per customer as the month's client revenue: 201 with the same JSON as POST .../uploads, and the
 * upload waits for Apply. Refusals: 409 `zoho_not_connected`, `zoho_org_not_chosen`,
 * `zoho_reconnect`; 400 `no_rows` (no invoice in the month); 502 `zoho_read_failed`. `tb` is always
 * 409 `zoho_tb_not_available`: Zoho Books gives apps no trial balance, so it stays an Excel import.
 */
const syncBody = z.object({ what: z.enum(['sales', 'tb'], { message: 'bad_what' }) });

export async function POST(request: Request, context: RouteContext<{ id: string; month: string }>) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    const { what } = await body(request, syncBody);
    return NextResponse.json(await syncMisFromZoho(guard.ctx, id, month.parse(m), what), { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
