import { NextResponse } from 'next/server';
import { z } from 'zod';
import { canStartBook, createBook, listMyBooks } from '@/db/repositories/mis';
import { isFirmWideAdmin } from '@/lib/auth';
import { body, denied, guardMis, misError, month, uuid } from '../_respond';

/**
 * GET  /api/mis/books — the books the caller may edit, whether they may start one, and whether
 *      they manage the MIS team (firm-wide admins).
 * POST /api/mis/books — start a book (firm-wide admins, managers and the MIS team).
 */
export async function GET() {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  try {
    return NextResponse.json({ books: await listMyBooks(guard.ctx), canStart: await canStartBook(guard.ctx), managesTeam: isFirmWideAdmin(guard.ctx.role) });
  } catch (e) {
    return misError(e);
  }
}

const NewBook = z.object({
  orgName: z.string().min(1, 'org_name_required').max(200),
  managerUserId: uuid.nullable().optional(),
  engagementId: uuid.nullable().optional(),
  currency: z.string().length(3).optional(),
  firstMonth: month.nullable().optional(),
});

export async function POST(request: Request) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  try {
    const input = await body(request, NewBook);
    return NextResponse.json({ book: await createBook(guard.ctx, input) }, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
