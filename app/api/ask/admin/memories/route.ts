import { NextResponse } from 'next/server';
import { z } from 'zod';
import { addAgentRule, decideMemory, listSharedMemories, setMemoryEnabled } from '@/db/repositories/ask-memories';
import { parseJsonBody } from '@/lib/api/parse-body';
import { isFirmWideAdmin } from '@/lib/auth';
import { draftMemory } from '@/lib/ask/memory/memory';
import { isSpecialistId, specialistOptions } from '@/lib/ask/memory/specialist';
import { requireAsk } from '@/lib/ask/route-guard';

/**
 * The Teach queue: what Ask VCFO was asked to learn for a project or the whole firm. Firm admins
 * and super admins only; the repository enforces the same rule.
 *
 * GET   ?status=proposed|approved|rejected&agent=<task id>   the rows to review or manage, optionally
 *       one specialist's playbook only, with the list of specialists for the filter
 * POST  { agentId, text }                    a firm admin adds a rule to one specialist's playbook
 * PATCH { id, decision, text?, scope?, question?, expect? }   approve or reject, optionally reworded,
 *       widened to the firm, and with the question that becomes its regression case
 * PATCH { id, enabled }                      switch an approved rule on or off
 */
const STATUSES = ['proposed', 'approved', 'rejected'] as const;

const draftError = (reason: 'empty' | 'identity_number'): string =>
  reason === 'identity_number' ? 'A rule cannot hold an identity number such as a PAN, Aadhaar or DIN.' : 'Write the rule as a full sentence.';

export async function GET(request: Request) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  if (!isFirmWideAdmin(gate.ctx.role)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const asked = params.get('status');
  const status = STATUSES.find((s) => s === asked) ?? 'proposed';
  const agent = params.get('agent');
  const agentId = isSpecialistId(agent) ? agent : null;
  return NextResponse.json({ status, agentId, agents: specialistOptions(), rows: await listSharedMemories(gate.ctx, status, { agentId }) });
}

const addSchema = z.object({ agentId: z.string().trim().min(1).max(80), text: z.string().trim().max(400) });

export async function POST(request: Request) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  if (!isFirmWideAdmin(gate.ctx.role)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const body = await parseJsonBody(request, addSchema);
  if (body.ok === false || !isSpecialistId(body.data.agentId)) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const draft = draftMemory(body.data.text);
  if (draft.ok === false) {
    return NextResponse.json({ error: draftError(draft.reason) }, { status: 400 });
  }
  const row = await addAgentRule(gate.ctx, { agentId: body.data.agentId, key: draft.key, value: draft.value });
  return row ? NextResponse.json({ ok: true, id: row.id }) : NextResponse.json({ error: 'Invalid request' }, { status: 400 });
}

const bodySchema = z.union([
  z.object({ id: z.string().uuid(), enabled: z.boolean() }),
  z.object({
    id: z.string().uuid(),
    decision: z.enum(['approve', 'reject']),
    text: z.string().trim().max(400).optional(),
    scope: z.enum(['keep', 'firm']).optional(),
    question: z.string().trim().max(500).optional(),
    expect: z.string().trim().max(1000).optional(),
    avoid: z.string().trim().max(1000).optional(),
  }),
]);

export async function PATCH(request: Request) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  if (!isFirmWideAdmin(gate.ctx.role)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

  if ('enabled' in body.data) {
    const done = await setMemoryEnabled(gate.ctx, body.data.id, body.data.enabled);
    return done ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const { id, decision, text, scope, question, expect, avoid } = body.data;
  let reworded: { value: { text: string }; key: string } | undefined;
  if (decision === 'approve' && text) {
    const draft = draftMemory(text);
    if (draft.ok === false) {
      return NextResponse.json({ error: draftError(draft.reason) }, { status: 400 });
    }
    reworded = { value: draft.value, key: draft.key };
  }
  try {
    const row = await decideMemory(gate.ctx, id, {
      decision,
      ...(reworded ?? {}),
      scope,
      evalCase: question && expect ? { question, expect, avoid } : undefined,
    });
    return row ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
  } catch (error) {
    // The same sentence is already a rule in that scope.
    // Drizzle wraps the Postgres error, so the constraint name sits on the cause.
    const cause = error instanceof Error ? (error.cause as { message?: string; constraint?: string } | undefined) : undefined;
    const detail = `${error instanceof Error ? error.message : ''} ${cause?.message ?? ''} ${cause?.constraint ?? ''}`;
    if (/ask_memories_scope_key_uq/.test(detail)) {
      return NextResponse.json({ error: 'That rule already exists in this scope.' }, { status: 409 });
    }
    throw error;
  }
}
