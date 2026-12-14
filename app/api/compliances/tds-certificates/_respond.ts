import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { parsePeriod, TdsCertificateError } from '@/db/repositories/tds-certificates';
import { DEMO_BLOCKED_MESSAGE, isDemoBlockedError } from '@/lib/demo-logins';

/**
 * Shared parts of the /api/compliances/tds-certificates routes (docs/specs/tds-certificates/PLAN.md):
 * the staff guard, the error mapping and field schemas. Which client a person reaches is decided in
 * the repository (`listScopedEngagementIds`); the guard only keeps other roles out early.
 */
export function guardTds() {
  return requireAnyRole('super_admin', 'admin', 'manager', 'intern');
}

export function denied(guard: { status: number; error: string }) {
  return NextResponse.json({ error: guard.error }, { status: guard.status });
}

export function tdsError(e: unknown) {
  if (e instanceof TdsCertificateError) return NextResponse.json({ error: e.code, ...(e.detail ? { detail: e.detail } : {}) }, { status: e.status });
  if (e instanceof z.ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? 'invalid' }, { status: 400 });
  if (isDemoBlockedError(e)) return NextResponse.json({ error: DEMO_BLOCKED_MESSAGE, code: 'demo_blocked' }, { status: 403 });
  console.error('[tds-certificates] route failed', e instanceof Error ? e.message : e);
  return NextResponse.json({ error: 'server_error' }, { status: 500 });
}

export async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const raw = await request.json().catch(() => ({}));
  return schema.parse(raw);
}

export const uuid = z.string().uuid('bad_id');
export const periodSchema = z.object({ form: z.enum(['16', '16A']), fy: z.string().max(20), quarter: z.string().max(4).default('') });

/** The client and period of a GET: `?client=&form=&fy=&quarter=`. */
export function queryPeriod(request: Request) {
  const q = new URL(request.url).searchParams;
  return { client: q.get('client') ?? '', period: parsePeriod({ form: q.get('form'), fy: q.get('fy'), quarter: q.get('quarter') }) };
}

export type RouteContext<P extends Record<string, string> = { id: string }> = { params: Promise<P> };
