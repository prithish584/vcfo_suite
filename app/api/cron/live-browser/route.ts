import { NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/api/cron-auth';
import { sweepAllDatabases } from '@/lib/live-browser/reap';

/**
 * POST /api/cron/live-browser — the live browser reaper in production (LB-01). Inngest crons do
 * not run there, so an AWS EventBridge rule calls this every five minutes with the
 * `x-cron-secret` header (infra/cron.tf). It ends open sessions that are idle, over time, lost by
 * the broker, or stopped by the kill switch. Without CRON_SECRET set, or with a wrong secret, it
 * answers 404.
 */
export async function POST(request: Request) {
  if (!cronAuthorized(request)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  try {
    const result = await sweepAllDatabases(new Date());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[live-browser] cron sweep failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'sweep_failed' }, { status: 500 });
  }
}
