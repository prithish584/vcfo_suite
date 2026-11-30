import { NextResponse } from 'next/server';
import { z } from 'zod';
import { saveLedgerMap } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, uuid, type RouteContext } from '../../../_respond';

/** PUT /api/mis/books/:id/ledger-map { entries: [{ ledger, headId }] } — map ledgers; merges into the saved map. */
const Entries = z.object({ entries: z.array(z.object({ ledger: z.string().min(1).max(300), headId: uuid })).min(1).max(1000) });

export async function PUT(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const { entries } = await body(request, Entries);
    return NextResponse.json({ saved: await saveLedgerMap(guard.ctx, id, entries) });
  } catch (e) {
    return misError(e);
  }
}
