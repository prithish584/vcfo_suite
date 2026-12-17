import { NextResponse } from 'next/server';
import { systemBookedDemoSlots } from '@/db/repositories/demo-requests';
import { liveDemoBookingConfig } from '@/lib/growth/demo-booking-config';
import { freeDemoSlots } from '@/lib/growth/demo-slots';

/**
 * GET /api/public/demo-slots — the free demo times for the Book a demo "Pick a time" step and
 * the /demo/time page (17 Dec 2026). Public: it returns slot times only, never who booked what.
 * Holidays (national and Firm settings > Holidays) are never offered.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  const now = new Date();
  try {
    const [booked, cfg] = await Promise.all([systemBookedDemoSlots(now), liveDemoBookingConfig()]);
    return NextResponse.json({ slots: freeDemoSlots(now, booked, cfg) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[demo-slots] read failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not load the times. Try again.' }, { status: 500 });
  }
}
