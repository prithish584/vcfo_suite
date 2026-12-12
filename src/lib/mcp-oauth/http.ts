/**
 * Request and reply helpers for the sign-in routes. Pure: Web `Request` and `Response` only.
 */
import type { Params } from './grants';

export const MAX_BODY = 16 * 1024;

export const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' } as const;

/** The metadata, registration, token and revocation routes take calls from any site; none uses cookies. */
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version',
  'Access-Control-Max-Age': '600',
} as const;

export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NO_STORE, ...CORS, ...extra } });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

export type ReadBody<T> = { ok: true; value: T } | { ok: false; status: number; error: string; description: string };

async function text(request: Request): Promise<ReadBody<string>> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > MAX_BODY) return { ok: false, status: 413, error: 'invalid_request', description: 'The request is too large.' };
  const raw = await request.text();
  if (raw.length > MAX_BODY) return { ok: false, status: 413, error: 'invalid_request', description: 'The request is too large.' };
  return { ok: true, value: raw };
}

/** A JSON object body (registration). */
export async function readJson(request: Request): Promise<ReadBody<unknown>> {
  const t = await text(request);
  if (t.ok === false) return t;
  try {
    return { ok: true, value: JSON.parse(t.value) };
  } catch {
    return { ok: false, status: 400, error: 'invalid_client_metadata', description: 'The body is not JSON.' };
  }
}

/**
 * Form fields (token, revocation, consent): `application/x-www-form-urlencoded` as RFC 6749 says, or a
 * flat JSON object of strings. A field given twice is refused (RFC 6749 §3.2).
 */
export async function readParams(request: Request): Promise<ReadBody<Params>> {
  const t = await text(request);
  if (t.ok === false) return t;
  const type = (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const out: Params = {};
  if (type === 'application/json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(t.value);
    } catch {
      return { ok: false, status: 400, error: 'invalid_request', description: 'The body is not JSON.' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, status: 400, error: 'invalid_request', description: 'The body must be an object.' };
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (typeof v === 'string') out[k] = v;
    return { ok: true, value: out };
  }
  if (type !== 'application/x-www-form-urlencoded' && type !== '') {
    return { ok: false, status: 415, error: 'invalid_request', description: 'Send the fields as application/x-www-form-urlencoded.' };
  }
  const form = new URLSearchParams(t.value);
  for (const key of new Set(form.keys())) {
    const all = form.getAll(key);
    if (all.length > 1) return { ok: false, status: 400, error: 'invalid_request', description: `${key} is given more than once.` };
    out[key] = all[0];
  }
  return { ok: true, value: out };
}

/** The bearer token of a request, or null. */
export function bearerToken(request: Request): string | null {
  const h = request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(\S+)\s*$/i.exec(h);
  return m ? m[1]! : null;
}
