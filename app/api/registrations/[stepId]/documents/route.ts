import { NextResponse } from 'next/server';
import { requireAuth } from '@/auth/guards';
import { listRegistrationDocuments } from '@/db/repositories/credentials';
import { credentialsError } from '../../../client/credentials/_respond';
import { parseRegistrationDocumentsParams } from './_params';

type RouteContext = { params: Promise<{ stepId: string }> };

/**
 * GET /api/registrations/:stepId/documents?engagementId= — every document of one registration:
 * the certificate, each file and its earlier versions, and the files the client sent. Each row
 * carries same-origin download and open routes that check access again. A client always gets its
 * own engagement (and nothing before the step is released to it); staff must send `engagementId`
 * and pass the engagement access check. Storage keys never leave the server.
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status });
  const parsed = parseRegistrationDocumentsParams(request, (await context.params).stepId);
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'invalid_query' }, { status: 400 });
  try {
    const out = await listRegistrationDocuments(guard.ctx, parsed.data);
    const documents = out.files.map(({ storageKey: _storageKey, ...file }) => file);
    return NextResponse.json(
      { ok: true, engagementId: out.engagementId, stepId: out.stepId, documents },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (e) {
    return credentialsError(e);
  }
}
