import { NextResponse } from 'next/server';
import { z } from 'zod';
import { importTdsRecipients } from '@/db/repositories/tds-certificates';
import { body, denied, guardTds, tdsError } from '../../_respond';

/** POST /api/compliances/tds-certificates/recipients/import — `{ client, text }`: pasted rows of PAN, name, email and optionally kind. */
export async function POST(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    const b = await body(request, z.object({ client: z.string().min(1), text: z.string().max(500_000) }));
    return NextResponse.json(await importTdsRecipients(guard.ctx, b.client, b.text));
  } catch (e) {
    return tdsError(e);
  }
}
