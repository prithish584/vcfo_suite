import { NextResponse } from 'next/server';
import { z } from 'zod';
import { notifyAgentDecision } from '@/lib/ask/agent/notify';
import { decideChangeset, rejectChangeset } from '@/lib/ask/changeset/apply';
import { changesetRefusal } from '@/lib/ask/changeset/route-errors';
import { loadChangesetView } from '@/lib/ask/changeset/view';
import { requireAsk } from '@/lib/ask/route-guard';

type RouteContext = { params: Promise<{ id: string }> };

const body = z.union([
  z.object({ contentHash: z.string().length(64), accept: z.array(z.string().uuid()).min(1).max(200) }),
  z.object({ reject: z.literal(true) }),
]);

/** POST: a person's approval of the rows they accepted. The agent has no call that reaches this. */
export async function POST(request: Request, context: RouteContext) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  const { id } = await context.params;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  try {
    if ('reject' in parsed.data) await rejectChangeset(gate.ctx, id);
    else await decideChangeset(gate.ctx, id, parsed.data);
    // A card an agent run prepared wakes that run; it never throws and sends nothing with the loop off.
    // The run id comes back on the view so the panel polls the run until its closing answer.
    const agentRunId = await notifyAgentDecision(gate.ctx, id);
    const view = await loadChangesetView(gate.ctx, id);
    return NextResponse.json(view && agentRunId ? { ...view, agentRunId } : view);
  } catch (error) {
    return changesetRefusal(error);
  }
}
