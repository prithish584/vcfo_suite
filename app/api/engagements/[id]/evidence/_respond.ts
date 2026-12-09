import { NextResponse } from 'next/server';
import type { AuthContext } from '@/auth/guards';
import { EvidenceError } from '@/db/repositories/compliance-evidence';
import { publicErrorMessage } from '@/lib/api-error';
import { EvidenceSourceError, reconnectHref } from '@/lib/onboarding/evidence/sharepoint';

/** The staff roles that reach the evidence step; the repository narrows by project and by action. */
export const EVIDENCE_STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

/**
 * Maps an evidence error to a response. The step's own refusals carry their status and a sentence
 * the page shows as it is; a SharePoint refusal that needs the person to reconnect Microsoft 365
 * also carries `reconnect` and the link to Settings > Connections. Anything else is logged and
 * answered with a code.
 */
export function evidenceErrorResponse(err: unknown, code: string, ctx?: AuthContext) {
  if (err instanceof EvidenceSourceError) {
    return NextResponse.json(
      { error: err.message, ...(err.reconnect ? { code: 'reconnect', reconnect: true, reconnectHref: ctx ? reconnectHref(ctx) : null } : {}) },
      { status: err.status },
    );
  }
  if (err instanceof EvidenceError) return NextResponse.json({ error: err.message }, { status: err.status });
  const message = publicErrorMessage(err, code);
  const status = message === 'not_found' ? 404 : message === 'not_permitted' ? 403 : message === code ? 500 : 400;
  return NextResponse.json({ error: message }, { status });
}
