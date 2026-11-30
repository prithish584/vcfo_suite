import { NextResponse } from 'next/server';
import { z } from 'zod';
import { columnsOf, getLedgerMap, listReportHeads, listServiceLines, saveReportHeads, saveServiceLines } from '@/db/repositories/mis';
import { HEAD_TYPES } from '@/lib/mis/model';
import { body, denied, guardMis, misError, uuid, type RouteContext } from '../../../_respond';

/**
 * GET /api/mis/books/:id/setup — service lines, report heads, the ledger map and the timesheet
 * columns, for the mapping cards and Book settings.
 * PUT /api/mis/books/:id/setup { serviceLines?, reportHeads? } — the manager edits the structure.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const serviceLines = await listServiceLines(guard.ctx, id);
    const reportHeads = await listReportHeads(guard.ctx, id);
    const ledgerMap = await getLedgerMap(guard.ctx, id);
    const columns = await columnsOf(id);
    return NextResponse.json({ serviceLines, reportHeads, ledgerMap, columns });
  } catch (e) {
    return misError(e);
  }
}

const Structure = z.object({
  serviceLines: z
    .array(z.object({ code: z.string().min(1).max(60), name: z.string().max(120).optional(), kind: z.enum(['line', 'overhead_pool']), sort: z.number().int(), active: z.boolean().optional() }))
    .max(40)
    .optional(),
  reportHeads: z.array(z.object({ name: z.string().min(1).max(120), type: z.enum(HEAD_TYPES), serviceLineId: uuid.nullable(), sort: z.number().int() })).max(200).optional(),
});

export async function PUT(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const input = await body(request, Structure);
    const serviceLines = input.serviceLines ? await saveServiceLines(guard.ctx, id, input.serviceLines) : undefined;
    const reportHeads = input.reportHeads
      ? await saveReportHeads(guard.ctx, id, input.reportHeads.map((h) => ({ ...h, serviceLineId: h.serviceLineId ?? null })))
      : undefined;
    return NextResponse.json({ serviceLines, reportHeads });
  } catch (e) {
    return misError(e);
  }
}
