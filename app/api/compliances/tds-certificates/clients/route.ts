import { NextResponse } from 'next/server';
import { listTdsClients } from '@/db/repositories/tds-certificates';
import { denied, guardTds, tdsError } from '../_respond';

/** GET /api/compliances/tds-certificates/clients — the clients this person may pick. */
export async function GET() {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    return NextResponse.json({ clients: await listTdsClients(guard.ctx) });
  } catch (e) {
    return tdsError(e);
  }
}
