/**
 * In-memory per-user rate limit.
 *
 * ⚠️ TODO before scaling: replace with Upstash Redis (or similar distributed
 * store). On Vercel Serverless, each cold-start resets this Map — the limit
 * is not enforced across concurrent function instances.
 * See: https://upstash.com/docs/redis/sdks/ratelimit-ts/overview
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 5;

/** "Download all" ZIPs (registration documents, filing proofs): 10 a minute per person. */
const ZIP_WINDOW_MS = 60 * 1000;
const ZIP_MAX_REQUESTS = 10;

function checkRateLimit(bucketKey: string, userId: string, max = MAX_REQUESTS, windowMs = WINDOW_MS): boolean {
  const key = `${bucketKey}:${userId}`;
  const now = Date.now();
  const entry = buckets.get(key);

  if (!entry || now >= entry.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (entry.count >= max) {
    return false;
  }

  buckets.set(key, { ...entry, count: entry.count + 1 });
  return true;
}

export function checkWelcomeEmailRateLimit(userId: string): boolean {
  return checkRateLimit('welcome-email', userId);
}

export function checkInternCreateRateLimit(userId: string): boolean {
  return checkRateLimit('intern-create', userId);
}

/** One bucket for every "Download all" ZIP route: each ZIP streams many storage objects. */
export function checkZipDownloadRateLimit(userId: string): boolean {
  return checkRateLimit('zip-download', userId, ZIP_MAX_REQUESTS, ZIP_WINDOW_MS);
}
