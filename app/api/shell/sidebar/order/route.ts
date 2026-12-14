import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnAccount } from '@/auth/guards';
import { getOwnSidebarOrder, setOwnSidebarOrder } from '@/db/repositories/sidebar-prefs';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';
import { NAV_ORDER_MAX_KEYS, NAV_ORDER_MAX_KEY_LENGTH, NAV_ORDER_SURFACES, isNavOrderSurface } from '@/lib/shell/nav-order';

const putSchema = z
  .object({
    surface: z.enum(NAV_ORDER_SURFACES),
    /** The row keys in the person's order; null puts the sidebar back in the app's order. */
    order: z.array(z.string().min(1).max(NAV_ORDER_MAX_KEY_LENGTH)).max(NAV_ORDER_MAX_KEYS).nullable(),
  })
  .strict();

/**
 * GET /api/shell/sidebar/order?surface=staff|portal — the caller's own sidebar order (owner
 * request, 14 Dec 2026), or null for the app's order. Any signed-in person; the repository keys
 * every read by the caller.
 */
export async function GET(request: Request) {
  const guard = await requireOwnAccount();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const surface = new URL(request.url).searchParams.get('surface') ?? 'staff';
  if (!isNavOrderSurface(surface)) return NextResponse.json({ error: 'invalid_surface' }, { status: 400 });
  try {
    const order = await getOwnSidebarOrder(guard.ctx, surface);
    return NextResponse.json({ order }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return NextResponse.json({ error: publicErrorMessage(err, 'sidebar_order_failed') }, { status: 500 });
  }
}

/** PUT — save the caller's own order for one sidebar, or reset it with `order: null`. */
export async function PUT(request: Request) {
  const guard = await requireOwnAccount();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const body = await parseJsonBody(request, putSchema);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: 400 });
  try {
    const order = await setOwnSidebarOrder(guard.ctx, body.data.surface, body.data.order);
    return NextResponse.json({ order });
  } catch (err) {
    return NextResponse.json({ error: publicErrorMessage(err, 'sidebar_order_failed') }, { status: 500 });
  }
}
