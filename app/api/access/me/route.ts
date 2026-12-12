import { NextResponse } from 'next/server';
import { requireAuth } from '@/auth/guards';
import { guardResponse } from '../_respond';

/**
 * GET /api/access/me — the signed-in person's module keys, for the sidebar and the page gate.
 * `keys` is null for a role the catalog does not cover (client), which the client treats as "no
 * module limits". The API gate in src/auth/guards.ts is the real lock; this only shapes the UI.
 */
export async function GET() {
  const g = await requireAuth();
  if (g.ok === false) return guardResponse(g);
  return NextResponse.json({ role: g.ctx.role, keys: g.ctx.access ?? null }, { headers: { 'cache-control': 'no-store' } });
}
