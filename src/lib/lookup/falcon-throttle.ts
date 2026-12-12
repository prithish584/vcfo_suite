import { systemTakeRateLimit } from '@/db/repositories/rate-limits';

/** Every FalconeBiz call is billed. One person gets this many provider calls an hour; cache hits are free. */
export const FALCON_CALLS_PER_HOUR = 60;
const HOUR_MS = 60 * 60 * 1000;

export const FALCON_THROTTLED = 'Too many MCA lookups this hour. Try again later, or fill the details by hand.';

/**
 * Counts one provider call for this person and says whether it may go ahead. A counter that
 * cannot be read lets the call through: the limit guards the bill, it must not stop the lookup.
 */
export async function takeFalconCall(userId: string): Promise<boolean> {
  try {
    return await systemTakeRateLimit(`falcon:${userId}`, FALCON_CALLS_PER_HOUR, HOUR_MS);
  } catch (err) {
    console.warn('[falcon] rate limit not checked', err instanceof Error ? err.message : err);
    return true;
  }
}
