import { timingSafeEqual } from 'node:crypto';
import { cleanEmail, MIN_TOKEN_LENGTH } from './config';

/**
 * Who is calling. Firm OS proves itself with the shared key in `Authorization: Bearer`, and names the
 * person who asked with `X-VCFO-Acting-User` (their SBC email). The name is believed only because
 * the key is right: the key is the trust, the header only picks whose scope applies. Pure.
 */

export const ACTING_USER_HEADER = 'x-vcfo-acting-user';

/** The bearer value of the request, or null. */
export function bearerOf(request: Request): string | null {
  const raw = request.headers.get('authorization') ?? '';
  const match = raw.match(/^Bearer\s+(\S{1,512})$/i);
  return match ? match[1]! : null;
}

/** True when the given key equals the secret. A secret shorter than the minimum matches nothing. */
export function tokenMatches(given: string | null, secret: string | undefined): boolean {
  if (!given || !secret || secret.length < MIN_TOKEN_LENGTH) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The person Firm OS names, as a clean email, or null when it names none or a malformed one. */
export function actingEmailOf(request: Request): string | null {
  return cleanEmail(request.headers.get(ACTING_USER_HEADER));
}

export type ActorChoice =
  | { kind: 'person'; email: string }
  | { kind: 'service'; email: string }
  | { kind: 'none' };

/** The person when named; else the service login when one is set; else nobody (the call is refused). */
export function chooseActor(acting: string | null, serviceEmail: string | null): ActorChoice {
  if (acting) return { kind: 'person', email: acting };
  if (serviceEmail) return { kind: 'service', email: serviceEmail };
  return { kind: 'none' };
}
