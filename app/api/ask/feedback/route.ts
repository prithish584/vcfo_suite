import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { addFeedbackReason, linkFeedbackMemory, recordAnswerFeedback } from '@/db/repositories/ask-feedback';
import { captureVote } from '@/lib/ask/memory/capture';
import { parseJsonBody } from '@/lib/api/parse-body';

const bodySchema = z.object({
  vote: z.enum(['up', 'down']),
  messageId: z.string().uuid().optional(),
  question: z.string().max(2000).optional(),
  answer: z.string().max(4000).optional(),
});

/**
 * POST /api/ask/feedback — thumbs up or down under a staff Ask VCFO answer (G-24).
 * The staff twin of `/api/client/portal/feedback`; the vote is stored for the
 * caller only, and a message id counts only when it is in their own conversation.
 */
export async function POST(request: Request) {
  const guard = await requireAnyRole('super_admin', 'admin', 'manager', 'intern');
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ error: 'Invalid feedback' }, { status: 400 });
  return NextResponse.json(await recordAnswerFeedback(guard.ctx, body.data), { status: 201 });
}

const reasonSchema = z.object({ id: z.string().uuid(), reason: z.string().trim().min(4).max(1000) });

/**
 * PATCH /api/ask/feedback — why a down vote was given. The reason is saved on the caller's own vote
 * and offered to the firm admins as a rule to review (the learning loop). Nothing is applied here.
 */
export async function PATCH(request: Request) {
  const guard = await requireAnyRole('super_admin', 'admin', 'manager', 'intern');
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const body = await parseJsonBody(request, reasonSchema);
  if (body.ok === false) return NextResponse.json({ error: 'Invalid feedback' }, { status: 400 });
  const vote = await addFeedbackReason(guard.ctx, body.data.id, body.data.reason);
  if (!vote) return NextResponse.json({ error: 'This vote cannot take a reason' }, { status: 404 });
  const memoryId = await captureVote(guard.ctx, { ...vote, reason: body.data.reason });
  // The proposed rule and the vote are one item on the admin review list.
  if (memoryId) await linkFeedbackMemory(guard.ctx, vote.id, memoryId).catch(() => undefined);
  return NextResponse.json({ proposed: Boolean(memoryId) });
}
