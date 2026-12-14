import { NextResponse } from 'next/server';
import { z } from 'zod';
import { decideScreen } from '@/lib/ask/agent/screen';
import { requireAsk } from '@/lib/ask/route-guard';
import { SCREEN_BATCH_MAX } from '@/lib/navigator/types';

const UUID = /^[0-9a-f-]{36}$/i;

const resultSchema = z.object({
  toolUseId: z.string().min(1).max(200),
  status: z.enum(['done', 'failed', 'declined', 'refused', 'skipped']),
  note: z.string().max(2_000),
  download: z.string().max(300).optional(),
});

const bodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('report'),
    report: z.object({
      batchId: z.string().min(1).max(300),
      results: z.array(resultSchema).max(SCREEN_BATCH_MAX),
      screen: z.string().max(40_000),
      url: z.string().max(1_000),
    }),
  }),
  z.object({ action: z.literal('stop') }),
]);

/**
 * POST /api/ask/runs/:id/screen: the person's browser reports a batch of screen steps, or the
 * person pressed Stop (the in-app navigator, docs/context/notes/ask-navigator.md).
 * Staff only: a client's chat has no agent run, so a client is turned away with 403. Only the run's
 * owner reaches it; anyone else's run answers 404, as for a run that does not exist.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  if (gate.ctx.role === 'client') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Send action report (with the batch results) or stop.' }, { status: 400 });
  try {
    const result = await decideScreen(gate.ctx, id, parsed.data);
    switch (result) {
      case 'not_found':
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      case 'not_waiting':
        return NextResponse.json({ error: 'This run is not waiting on these screen steps.' }, { status: 409 });
      default:
        return NextResponse.json({ ok: true, status: result, runId: id });
    }
  } catch (error) {
    console.error('[ask-vcfo] screen report failed', error);
    return NextResponse.json({ error: 'Could not record the screen steps' }, { status: 500 });
  }
}
