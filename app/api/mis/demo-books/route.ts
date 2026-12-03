import { NextResponse } from 'next/server';
import { z } from 'zod';
import { demoBooksPresent, loadDemoBook, removeDemoBooks } from '@/db/repositories/mis';
import { body, denied, guardMis, misError } from '../_respond';

/**
 * The three demo MIS books (owner, 3 Dec 2026), firm-wide admins only (403 `admin_only`):
 * GET    /api/mis/demo-books — which demo books exist.
 * POST   /api/mis/demo-books { index } — creates demo book 0, 1 or 2 (one per request, so each
 *        request stays short); a book that exists is left as it is.
 * DELETE /api/mis/demo-books — deletes the three demo books by name; no other book is touched.
 */
export const maxDuration = 120;

export async function GET() {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  try {
    return NextResponse.json({ present: await demoBooksPresent(guard.ctx) });
  } catch (e) {
    return misError(e);
  }
}

export async function POST(request: Request) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  try {
    const { index } = await body(request, z.object({ index: z.number().int().min(0).max(2) }));
    return NextResponse.json(await loadDemoBook(guard.ctx, index));
  } catch (e) {
    return misError(e);
  }
}

export async function DELETE() {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  try {
    return NextResponse.json(await removeDemoBooks(guard.ctx));
  } catch (e) {
    return misError(e);
  }
}
