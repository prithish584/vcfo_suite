import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getFeedbackForReview, listFeedbackForReview, setFeedbackReview } from '@/db/repositories/ask-feedback';
import { decideMemory, proposeMemory } from '@/db/repositories/ask-memories';
import { parseJsonBody } from '@/lib/api/parse-body';
import { isFirmWideAdmin } from '@/lib/auth';
import { draftMemory, holdsIdentityNumber } from '@/lib/ask/memory/memory';
import { requireAsk } from '@/lib/ask/route-guard';

/**
 * The thumbs up and thumbs down given to Ask VCFO answers, for the firm admins (Teach page).
 * Firm admins and super admins only; the repository enforces the same rule. Who voted is never sent.
 *
 * GET   ?vote=down|up&state=open|done|all     the votes to review
 * POST  { id, text, firm?, question?, expect? } make a rule from a thumbs-down answer. The admin is
 *       the reviewer, so the rule is approved at once. A question and what a right answer says
 *       become the rule's test case (`npm run eval:taught:live`).
 * PATCH { id, status: 'dismissed' | 'open' }   dismiss a thumbs down, or stop (or restart) a liked
 *       answer guiding similar questions
 */

const listSchema = z.object({ vote: z.enum(['up', 'down']).default('down'), state: z.enum(['open', 'done', 'all']).default('open') });

export async function GET(request: Request) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  if (!isFirmWideAdmin(gate.ctx.role)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const parsed = listSchema.safeParse({ vote: params.get('vote') ?? undefined, state: params.get('state') ?? undefined });
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const rows = await listFeedbackForReview(gate.ctx, parsed.data.vote, parsed.data.state);
  return NextResponse.json({ vote: parsed.data.vote, state: parsed.data.state, rows });
}

const ruleSchema = z.object({
  id: z.string().uuid(),
  text: z.string().trim().max(400),
  firm: z.boolean().optional(),
  question: z.string().trim().max(500).optional(),
  expect: z.string().trim().max(1000).optional(),
});

/** Extra context on the rule (what was asked, what the chat said), left out when it holds an identity number. */
const safe = (text: string, max: number): string | undefined => {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, max);
  return clean && !holdsIdentityNumber(clean) ? clean : undefined;
};

export async function POST(request: Request) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  if (!isFirmWideAdmin(gate.ctx.role)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const body = await parseJsonBody(request, ruleSchema);
  if (body.ok === false) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const vote = await getFeedbackForReview(gate.ctx, body.data.id);
  if (!vote || vote.vote !== 'down') return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const draft = draftMemory(body.data.text, { about: safe(vote.question, 200), wrong: safe(vote.answer, 300) });
  if (draft.ok === false) {
    const error = draft.reason === 'identity_number' ? 'A rule cannot hold an identity number such as a PAN, Aadhaar or DIN.' : 'Write the rule as a full sentence.';
    return NextResponse.json({ error }, { status: 400 });
  }
  const question = body.data.question || vote.question.trim().slice(0, 500);
  const evalCase = question && body.data.expect ? { question, expect: body.data.expect, avoid: safe(vote.answer, 1000) } : undefined;
  const firm = body.data.firm === true || !vote.engagementId;

  try {
    // A reason typed under the vote already proposed a rule: approve that one, in the admin's words.
    let rule = vote.memoryId
      ? await decideMemory(gate.ctx, vote.memoryId, { decision: 'approve', value: draft.value, key: draft.key, scope: firm ? 'firm' : 'keep', evalCase })
      : null;
    if (!rule) {
      const proposed = await proposeMemory(gate.ctx, {
        kind: 'rule',
        scope: firm ? 'firm' : 'project',
        key: draft.key,
        value: draft.value,
        source: 'vote',
        engagementId: firm ? null : vote.engagementId,
        sourceMessageId: vote.messageId,
      });
      if (!proposed) return NextResponse.json({ error: 'Could not save the rule' }, { status: 400 });
      rule = await decideMemory(gate.ctx, proposed.id, { decision: 'approve', evalCase });
    }
    if (!rule) return NextResponse.json({ error: 'Could not save the rule' }, { status: 400 });
    await setFeedbackReview(gate.ctx, vote.id, 'ruled', rule.id);
    return NextResponse.json({ ok: true, memoryId: rule.id });
  } catch (error) {
    // Drizzle wraps the Postgres error, so the constraint name sits on the cause.
    const cause = error instanceof Error ? (error.cause as { message?: string; constraint?: string } | undefined) : undefined;
    const detail = `${error instanceof Error ? error.message : ''} ${cause?.message ?? ''} ${cause?.constraint ?? ''}`;
    if (/ask_memories_scope_key_uq/.test(detail)) {
      return NextResponse.json({ error: 'That rule already exists. Find it under Rules in use.' }, { status: 409 });
    }
    throw error;
  }
}

const reviewSchema = z.object({ id: z.string().uuid(), status: z.enum(['dismissed', 'open']) });

export async function PATCH(request: Request) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  if (!isFirmWideAdmin(gate.ctx.role)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const body = await parseJsonBody(request, reviewSchema);
  if (body.ok === false) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const done = await setFeedbackReview(gate.ctx, body.data.id, body.data.status);
  return done ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}
