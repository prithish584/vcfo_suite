import { timingSafeEqual } from 'node:crypto';

/**
 * True when a cron call carries the right `x-cron-secret` header. AWS EventBridge sends it to the
 * `/api/cron/*` routes. Without CRON_SECRET set (at least 32 characters), every call is refused.
 */
export function cronAuthorized(request: Request, env: Record<string, string | undefined> = process.env): boolean {
  const secret = env.CRON_SECRET ?? '';
  const given = request.headers.get('x-cron-secret') ?? '';
  return secret.length >= 32 && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}
