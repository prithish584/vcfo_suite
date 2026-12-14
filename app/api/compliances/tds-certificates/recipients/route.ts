import { NextResponse } from 'next/server';
import { z } from 'zod';
import { removeTdsRecipient, saveTdsRecipient } from '@/db/repositories/tds-certificates';
import { body, denied, guardTds, tdsError, uuid } from '../_respond';

/**
 * POST   /api/compliances/tds-certificates/recipients — `{ client, id?, pan, name, email, kind, autoShare }` saves one recipient.
 * DELETE /api/compliances/tds-certificates/recipients?client=&id= — removes one.
 */
export async function POST(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    const b = await body(
      request,
      z.object({
        client: z.string().min(1),
        id: uuid.optional(),
        pan: z.string().max(20),
        name: z.string().max(200),
        email: z.string().max(320),
        kind: z.enum(['employee', 'vendor', 'client']),
        autoShare: z.boolean().default(true),
      }),
    );
    return NextResponse.json({ recipient: await saveTdsRecipient(guard.ctx, b.client, b) });
  } catch (e) {
    return tdsError(e);
  }
}

export async function DELETE(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  const q = new URL(request.url).searchParams;
  try {
    await removeTdsRecipient(guard.ctx, q.get('client') ?? '', q.get('id') ?? '');
    return NextResponse.json({ ok: true });
  } catch (e) {
    return tdsError(e);
  }
}
