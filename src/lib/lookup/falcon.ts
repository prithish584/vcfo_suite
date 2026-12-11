import { siteUrl } from '@/lib/site-url';

/**
 * FalconeBiz, the MCA data provider behind the DIN lookup and the CIN lookup
 * (docs/context/notes/mca-lookup.md). Every endpoint is a GET with the same three headers: the
 * raw key in `Authorization`, the number in a lookup header (`Din`, `Company`), and `Domain`.
 */

const FALCON_TIMEOUT_MS = 30_000;

/**
 * FalconeBiz asks for a `Domain` header beside the key: the domain the call is made from,
 * which is how they tie a key to a licence. It is not a website the firm has to build, and
 * there is nothing to buy for it — the Suite already runs on one.
 *
 * So the value is taken from `FALCON_API_DOMAIN` when it is set, and otherwise from the host
 * the Suite serves itself on (`SITE_URL`, which is `vcfosuite.com` in production). Setting
 * the variable is only needed when FalconeBiz has a different domain on file than the one the
 * app runs on.
 */
export function falconDomain(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.FALCON_API_DOMAIN?.trim();
  if (explicit) {
    // Tolerate a pasted URL: they want "sbctrack.in", not "https://sbctrack.in/".
    return explicit.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
  }
  try {
    return new URL(siteUrl()).hostname;
  } catch {
    return '';
  }
}

/** The key is the only thing that must be set; without it the lookup routes answer 503. */
export function falconApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return env.FALCON_API_KEY?.trim() ?? '';
}

export interface FalconProviderError {
  code: string;
  message: string;
}

/** Keys a body that only reports something carries; a record has keys beyond these. */
const STATUS_ONLY_KEYS = new Set(['message', 'msg', 'status', 'success', 'code', 'status_code']);

/**
 * FalconeBiz reports its own failures inside an HTTP 200, as `[{"error_code":"205",
 * "error_msg":"Access Denied - Invalid API"}]`. Known codes: 201 invalid CIN, 205 invalid key
 * or domain, 206 company not found. A bare `{ error: "…" }` is read too, and so is a
 * `{ message: "…" }` that holds nothing else (credits exhausted, a bad domain), because an
 * empty record would otherwise read as "not found".
 */
export function falconProviderError(body: unknown): FalconProviderError | null {
  const first = Array.isArray(body) ? body[0] : body;
  if (!first || typeof first !== 'object') return null;
  const row = first as Record<string, unknown>;
  const code = row.error_code == null ? '' : String(row.error_code).trim();
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  let message = text(row.error_msg) || text(row.error);
  const keys = Object.keys(row);
  if (!code && !message && keys.length > 0 && keys.every((k) => STATUS_ONLY_KEYS.has(k))) {
    message = text(row.message) || text(row.msg);
  }
  if (!code && !message) return null;
  return { code, message };
}

export type FalconResult =
  | { ok: true; raw: Record<string, unknown> }
  | { ok: false; status: 404 | 502; error: string };

export interface FalconGetInput {
  /** The endpoint, e.g. https://www.falconebiz.com/api/company_details. */
  url: string;
  /** The lookup header the endpoint reads, e.g. `{ Company: cin }` or `{ Din: din }`. */
  lookup: Record<string, string>;
  /** What to say when the provider has no record for the number. */
  notFound: string;
  env?: NodeJS.ProcessEnv;
}

/** Codes FalconeBiz uses when the number is unknown or malformed rather than the call refused. */
const NOT_FOUND_CODES = new Set(['201', '206']);

function rejectedMessage(domain: string, detail: string): string {
  return (
    `The MCA provider rejected our API key, or the domain we sent (${domain || 'none'})${detail}. ` +
    'Check FALCON_API_KEY, that the FalconeBiz plan covers this lookup, and set FALCON_API_DOMAIN to the domain registered with FalconeBiz.'
  );
}

function fromProviderError(err: FalconProviderError, domain: string, notFound: string): FalconResult {
  if (NOT_FOUND_CODES.has(err.code)) return { ok: false, status: 404, error: notFound };
  if (err.code === '205') {
    return { ok: false, status: 502, error: rejectedMessage(domain, ` (error 205: ${err.message || 'Access Denied'})`) };
  }
  const label = err.code ? `error ${err.code}` : 'error';
  return { ok: false, status: 502, error: `MCA provider ${label}: ${err.message || 'no message'}` };
}

function fromHttpStatus(res: Response, text: string, domain: string, notFound: string): FalconResult {
  if (res.status === 401 || res.status === 403) return { ok: false, status: 502, error: rejectedMessage(domain, '') };
  if (res.status === 404) return { ok: false, status: 404, error: notFound };
  if (res.status === 429) {
    return { ok: false, status: 502, error: 'The MCA provider is rate limiting us. Wait a minute and try again.' };
  }
  return { ok: false, status: 502, error: `MCA provider returned ${res.status}: ${text.slice(0, 200) || res.statusText}` };
}

/**
 * One GET to FalconeBiz. The caller checks {@link falconApiKey} first (and answers 503 without
 * it), then normalises `raw`. A record that arrives wrapped in a one-item array is unwrapped.
 */
export async function falconGet(input: FalconGetInput): Promise<FalconResult> {
  const env = input.env ?? process.env;
  const domain = falconDomain(env);
  try {
    const res = await fetch(input.url, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: falconApiKey(env),
        ...input.lookup,
        ...(domain ? { Domain: domain } : {}),
      },
      signal: AbortSignal.timeout(FALCON_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return fromHttpStatus(res, text, domain, input.notFound);
    }

    const text = await res.text().catch(() => '');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      // A maintenance page or a proxy error, not an answer about the number: never "not found".
      return { ok: false, status: 502, error: 'The MCA provider sent an answer we could not read. Try again in a few minutes.' };
    }
    const providerError = falconProviderError(body);
    if (providerError) return fromProviderError(providerError, domain, input.notFound);

    const record = Array.isArray(body) ? body[0] : body;
    if (!record || typeof record !== 'object') return { ok: false, status: 404, error: input.notFound };
    return { ok: true, raw: record as Record<string, unknown> };
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    const message = err instanceof Error ? err.message : 'Unknown error';
    return {
      ok: false,
      status: 502,
      error: timedOut
        ? 'MCA did not answer in 30 seconds. The portal is often slow — try again.'
        : `Could not reach the MCA provider: ${message}`,
    };
  }
}
