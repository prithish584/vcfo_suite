import { z } from 'zod';
import { getAction } from '@/lib/actions/registry';
import { agentMayExecute, type ActionContext } from '@/lib/actions/types';
import { parseAgentRunId } from '@/lib/agent-runs/contract';
import { getAgentRunView } from '@/lib/agent-runs/runs';
import { askFlags } from '@/lib/ask/config';
import { agentRunBlockFromView } from '@/lib/ask/templates/from-agent-runs';
import { assistStaffGuard, guardFailure, json } from '@/lib/assist-agents/http';
import { roleAppSegment } from '@/lib/auth-routes';

type RouteContext = { params: Promise<{ id: string }> };

const body = z.union([
  z.object({ control: z.enum(['pause', 'resume']) }).strict(),
  // A stop cannot be undone: the block asks "Stop this run?" first, and only that second press sends it.
  z.object({ control: z.literal('cancel'), confirm: z.literal(true) }).strict(),
]);

/**
 * POST /api/agent-runs/[id]/control — the buttons on the chat's agent run block (Phase 4, D2). `id` is
 * the contract id `<kind>:<uuid>`. Each press runs the matching `agents.*` action, so it goes through
 * `agentRunControls` and the kind's own path: the run is read again through its own repository (out
 * of scope reads as not found), the control must fit the run's kind and status now, and a refusal
 * comes back with its reason. Staff only. The answer carries the run as it is now, drawn as a block.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = await assistStaffGuard();
  if (guard.ok === false) return guardFailure(guard);
  const { id: raw } = await context.params;
  const id = decodeURIComponent(raw);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !parseAgentRunId(id)) return json({ ok: false, error: 'invalid_request' }, 400);

  const action = await getAction(`agents.${parsed.data.control}`);
  if (!action || !agentMayExecute(action.tier) || askFlags().killedTiers.has(action.tier)) return json({ ok: false, error: 'This control is switched off.' }, 423);
  const actx: ActionContext = { auth: guard.ctx, engagementId: null, conversationId: null, runId: null, now: new Date(), via: 'route' };
  try {
    const out = await action.execute(actx, action.input.parse({ runId: id }));
    const run = await getAgentRunView(guard.ctx, id).catch(() => null);
    const block = run ? agentRunBlockFromView({ ...run, href: run.href ?? `/app/${roleAppSegment(guard.ctx.role)}/assist-runs` }) : null;
    if (out.ok === false) return json({ ok: false, error: out.error, block }, 409);
    return json({ ok: true, summary: out.summary, block });
  } catch (error) {
    console.error('[agent-runs] control failed', error);
    return json({ ok: false, error: 'server_error' }, 500);
  }
}
