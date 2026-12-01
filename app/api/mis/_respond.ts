import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { MisError } from '@/db/repositories/mis';
import { MIS_STAFF_ROLES } from '@/lib/mis/roles';
import { DEMO_BLOCKED_MESSAGE, isDemoBlockedError } from '@/lib/demo-logins';

/**
 * Shared parts of the /api/mis routes (docs/specs/mis/PLAN.md, section 4): the staff guard, the
 * error mapping and field schemas. Which book a person may touch is decided in the repository
 * (its manager, its editors and the firm-wide admins); the guard only keeps other roles out early.
 */
export function guardMis() {
  return requireAnyRole(...MIS_STAFF_ROLES);
}

export function denied(guard: { status: number; error: string }) {
  return NextResponse.json({ error: guard.error }, { status: guard.status });
}

export function misError(e: unknown) {
  if (e instanceof MisError) return NextResponse.json({ error: e.code }, { status: e.status });
  if (e instanceof z.ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? 'invalid' }, { status: 400 });
  if (isDemoBlockedError(e)) return NextResponse.json({ error: DEMO_BLOCKED_MESSAGE, code: 'demo_blocked' }, { status: 403 });
  console.error('[mis] route failed', e instanceof Error ? e.message : e);
  return NextResponse.json({ error: 'server_error' }, { status: 500 });
}

/** Reads a JSON body against a schema; a bad body throws a ZodError that `misError` maps to 400. */
export async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const raw = await request.json().catch(() => ({}));
  return schema.parse(raw);
}

export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'bad_month');
export const uuid = z.string().uuid('bad_id');

export type RouteContext<P extends Record<string, string> = { id: string }> = { params: Promise<P> };

/** 10 MB: a trial balance or a timesheet export is far smaller. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
