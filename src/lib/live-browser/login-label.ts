/**
 * LB-10: one open live session per portal login (G21) is checked on the label the person typed,
 * such as `kestrel-mca` or `lead@firm.test`. People type the same login in slightly different
 * ways, so the check compares a key that folds only three things: width and look-alike forms
 * (Unicode NFKC), letter case, and whitespace (with invisible format characters such as a
 * zero-width space). Dots, dashes, underscores and every other character stay. They can tell two
 * real logins apart: `a.b@x.com` and `ab@x.com` are different accounts.
 * Pure, for the tests and the session repository.
 */
const FOLDED = /[\p{White_Space}\p{Cf}]/gu;

/** The label as it is saved and shown: NFKC and trimmed. */
export function cleanLoginLabel(label: string): string {
  return label.normalize('NFKC').trim();
}

/** The key two labels must share to name the same portal login. */
export function loginLabelKey(label: string): string {
  return cleanLoginLabel(label).toLowerCase().replace(FOLDED, '');
}
