import { NextResponse } from 'next/server';
import { AccessError } from '@/db/repositories/access';
import { publicErrorMessage } from '@/lib/api-error';

/** The JSON error for a failed access call: the rule's own message and status, or a plain 500. */
export function accessErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof AccessError) return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
  return NextResponse.json({ ok: false, error: publicErrorMessage(err, fallback) }, { status: 500 });
}

export function guardResponse(g: { status: number; error: string }): NextResponse {
  return NextResponse.json({ ok: false, error: g.error }, { status: g.status });
}
