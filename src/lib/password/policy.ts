/**
 * Rules for a new password and the forced password change (audit I-058). This module is safe for
 * the browser: the change-password page, the settings forms and the proxy import it. The check
 * against the shared temporary password lives in `./temp-password.ts`, which is server-only, so
 * that password never reaches a browser bundle that every person loads.
 */

export const MIN_NEW_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

/** The page that every signed-in person with `must_change_password` goes to. */
export const CHANGE_PASSWORD_PATH = '/change-password';

/** The 403 error code that an API route sends while the person must still change the password. */
export const PASSWORD_CHANGE_REQUIRED = 'password_change_required';

/** The token's sign-in method after a Microsoft sign-in (`authMethod` on the session). */
export const MICROSOFT_AUTH_METHOD = 'microsoft';

export type BasicPasswordProblem = 'password_too_short' | 'password_too_long' | 'password_same_as_current';
export type NewPasswordProblem = BasicPasswordProblem | 'password_is_temporary';

/** The rules the browser can check too: length, and not the current password. */
export function basicPasswordProblem(current: string, next: string): BasicPasswordProblem | null {
  if (next.length < MIN_NEW_PASSWORD_LENGTH) return 'password_too_short';
  if (next.length > MAX_PASSWORD_LENGTH) return 'password_too_long';
  if (next === current) return 'password_same_as_current';
  return null;
}

/**
 * Whether this session must change the password now. A demo login shares one password and
 * cannot change it. A Microsoft sign-in (H1) proves the person without a password, and the
 * person may not know any password, so it is never forced.
 */
export function effectiveMustChangePassword(input: {
  flag: boolean | null | undefined;
  isDemo: boolean | null | undefined;
  authMethod?: string | null;
}): boolean {
  if (input.isDemo || input.authMethod === MICROSOFT_AUTH_METHOD) return false;
  return input.flag === true;
}

/** Any control character or a backslash; browsers treat them as part of a host or ignore them. */
// eslint-disable-next-line no-control-regex -- deliberate: control characters are what this refuses.
const UNSAFE_NEXT = /[\u0000-\u001f\u007f\\]/;
const SAME_SITE_BASE = 'https://x.invalid';

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * Where to go after the password is changed: the same-site path in `next`, or `/` (the proxy
 * sends `/` to the role home). The value must be a path that resolves on this site. Control
 * characters and backslashes, plain or %-encoded, fall back to `/`.
 */
export function afterPasswordChangePath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/';
  const decoded = safeDecode(next);
  if (decoded === null || UNSAFE_NEXT.test(next) || UNSAFE_NEXT.test(decoded)) return '/';
  let url: URL;
  try {
    url = new URL(next, SAME_SITE_BASE);
  } catch {
    return '/';
  }
  if (url.origin !== SAME_SITE_BASE) return '/';
  if (url.pathname === CHANGE_PASSWORD_PATH) return '/';
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Plain-English text for each problem, for the page and for API error bodies. */
export const NEW_PASSWORD_PROBLEM_TEXT: Record<NewPasswordProblem, string> = {
  password_too_short: `Use at least ${MIN_NEW_PASSWORD_LENGTH} characters.`,
  password_too_long: `Use ${MAX_PASSWORD_LENGTH} characters or fewer.`,
  password_same_as_current: 'Choose a password that is different from your current password.',
  password_is_temporary: 'Do not use the temporary password. Choose your own password.',
};

/**
 * The first thing wrong with a change-password form, in plain words, or null when it can be
 * sent. The server also refuses the shared temporary password.
 */
export function changePasswordFormError(current: string, next: string, confirm: string): string | null {
  if (!current) return 'Type your current password.';
  const problem = basicPasswordProblem(current, next);
  if (problem) return NEW_PASSWORD_PROBLEM_TEXT[problem];
  if (next !== confirm) return 'The two new passwords do not match.';
  return null;
}

/** What an own-password route sends back for a result of `updateOwnPassword` other than 'ok'. */
export function ownPasswordFailure(
  result: NewPasswordProblem | 'invalid_credentials' | 'account_not_found',
): { status: 400 | 401 | 404; error: string; message: string } {
  if (result === 'account_not_found') {
    return { status: 404, error: result, message: 'This account has no password to change.' };
  }
  if (result === 'invalid_credentials') {
    return { status: 401, error: result, message: 'Your current password is not correct.' };
  }
  return { status: 400, error: result, message: NEW_PASSWORD_PROBLEM_TEXT[result] };
}
