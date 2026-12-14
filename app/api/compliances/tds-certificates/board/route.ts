import { NextResponse } from 'next/server';
import { getTdsBoard } from '@/db/repositories/tds-certificates';
import { denied, guardTds, queryPeriod, tdsError } from '../_respond';

/** GET /api/compliances/tds-certificates/board?client=&form=16|16A&fy=2026-27&quarter=Q1..Q4 — one client's certificates for a period. */
export async function GET(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    const { client, period } = queryPeriod(request);
    return NextResponse.json(await getTdsBoard(guard.ctx, client, period));
  } catch (e) {
    return tdsError(e);
  }
}
