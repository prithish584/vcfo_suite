import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { assertOutlookReady } from '@/db/repositories/outlook-connections';
import { cleanMisRecipients, getMisSendStatus, getVersion, managedBook, recordMisSend } from '@/db/repositories/mis';
import { buildMisEmail } from '@/lib/mis/email';
import { deliverMisSend } from '@/lib/mis/send';
import { outlookErrorCode } from '@/lib/receivables/summary-send';
import { body, denied, guardMis, misError, uuid, type RouteContext } from '../../../_respond';

const person = z.object({ email: z.string().max(200), name: z.string().max(120).optional() });
const schema = z.object({
  versionId: uuid,
  to: z.array(person).max(50),
  cc: z.array(person).max(50).default([]),
  bcc: z.array(person).max(50).default([]),
  subject: z.string().max(250).optional(),
  message: z.string().max(4000).optional(),
  parts: z.object({ kpis: z.boolean(), lines: z.boolean(), customers: z.boolean(), notes: z.boolean(), salary: z.boolean() }).partial().default({}),
  attachPack: z.boolean().default(true),
});

/**
 * POST /api/mis/books/:id/send — emails a published version from the sender's own Outlook, with
 * the MIS pack attached when asked. Only the book's manager or an admin sends. Everything that can
 * fail fast is checked first (addresses, the version, the Outlook link: 409 outlook_not_connected
 * or outlook_reconnect); the send is logged as `sending`, the route answers 202 { sendId }, and the
 * Graph call runs after the response. GET ?send=<sendId> is how the dialog learns the outcome.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const input = await body(request, schema);
    // Editors are refused before anything else is checked: only the manager or an admin sends.
    await managedBook(guard.ctx, id);
    const recipients = cleanMisRecipients({ to: input.to, cc: input.cc, bcc: input.bcc });
    const version = await getVersion(guard.ctx, input.versionId);
    if (version.bookId !== id) return NextResponse.json({ error: 'version_required' }, { status: 400 });
    const built = buildMisEmail(version.snapshot, { parts: input.parts, message: input.message, senderName: guard.ctx.name || guard.ctx.email });
    const subject = input.subject?.trim() || built.subject;
    const { msEmail } = await assertOutlookReady(guard.ctx);
    const send = await recordMisSend(guard.ctx, id, { versionId: version.id, subject, ...recipients });
    const ctx = guard.ctx;
    after(() => deliverMisSend(ctx, send.id, version.snapshot, { ...recipients, subject, html: built.html, text: built.text, attachPack: input.attachPack }));
    return NextResponse.json({ ok: true, sendId: send.id, from: msEmail }, { status: 202 });
  } catch (e) {
    const code = outlookErrorCode(e);
    if (code) return NextResponse.json({ error: code }, { status: 409 });
    return misError(e);
  }
}

export async function GET(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  await context.params;
  try {
    return NextResponse.json(await getMisSendStatus(guard.ctx, new URL(request.url).searchParams.get('send') ?? ''));
  } catch (e) {
    return misError(e);
  }
}
