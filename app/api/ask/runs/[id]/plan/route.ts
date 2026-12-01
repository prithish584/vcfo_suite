import { NextResponse } from 'next/server';
import { z } from 'zod';
import { agentPlanSchema } from '@/data/ask/schema';
import { decidePlan } from '@/lib/ask/agent/plan';
import { requireAsk } from '@/lib/ask/route-guard';

const UUID = /^[0-9a-f-]{36}$/i;

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('run') }),
  z.object({ action: z.literal('edit'), plan: agentPlanSchema }),
  z.object({ action: z.literal('cancel') }),
]);

/**
 * POST /api/ask/runs/:id/plan: the plan card's Run, Edit and Cancel (ask-general SPEC, Changes 4).
 * Staff only: a client never gets a plan, so a client is turned away with 403. Only the run's owner
 * decides it; anyone else's run answers 404, as for a run that does not exist.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  if (gate.ctx.role === 'client') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Send action run, edit (with the plan) or cancel.' }, { status: 400 });
  try {
    const result = await decidePlan(gate.ctx, id, parsed.data);
    switch (result) {
      case 'not_found':
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      case 'not_waiting':
        return NextResponse.json({ error: 'This plan has already been decided.' }, { status: 409 });
      case 'invalid':
        return NextResponse.json({ error: 'The edited plan needs a goal and 1 to 20 steps.' }, { status: 400 });
      default:
        return NextResponse.json({ ok: true, status: result, runId: id });
    }
  } catch (error) {
    console.error('[ask-vcfo] plan decision failed', error);
    return NextResponse.json({ error: 'Could not record the decision' }, { status: 500 });
  }
}
