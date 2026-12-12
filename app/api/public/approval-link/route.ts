import { NextResponse } from 'next/server';
import { actOnApprovalLink } from '@/lib/approvals/approval-link-act';
import { clientIp, createRateLimiter } from '@/lib/growth/demo-request';
import { siteUrl } from '@/lib/site-url';

/**
 * POST /api/public/approval-link — Approve or Send back from an approval email (owner answer Q12).
 * A form post from the confirm page /approval-link. No session: the signed, single-use, 72-hour
 * link names one approver, one step and one action, and every check runs again here
 * (`actOnApprovalLink`). Opening the link (a GET) never decides anything, so mail scanners that
 * follow links change nothing.
 */
const limiter = createRateLimiter({ limit: 20, windowMs: 10 * 60_000 });

export async function POST(request: Request) {
  if (!limiter.take(clientIp(request.headers))) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const form = await request.formData().catch(() => null);
  const token = String(form?.get('t') ?? '');
  const note = String(form?.get('note') ?? '').slice(0, 2000);
  const back = (q: string) => NextResponse.redirect(`${siteUrl()}/approval-link?t=${encodeURIComponent(token)}&${q}`, 303);
  try {
    const result = await actOnApprovalLink(token, note);
    return result.ok === false ? back(`error=${result.reason}`) : back(`done=${result.action}`);
  } catch (err) {
    console.error('[approval-link] failed', err instanceof Error ? err.message : err);
    return back('error=failed');
  }
}
