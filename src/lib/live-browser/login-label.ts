/**
 * LB-10: one open live session per portal login (G21) is checked on the label the person typed,
 * such as `kestrel-mca` or `lead@firm.test`. People type the same login in different ways, so the
 * check compares a normalised key: Unicode NFKC (full-width and look-alike forms become plain
 * ones), lower case, and only letters, digits, combining marks and `@` kept. "Kestrel-MCA",
 * "kestrel mca" and "KESTREL_MCA" are then one login. A label with no letter or digit at all keeps
 * its lower-case text, so it never becomes an empty key that would match every other such label.
 * Pure, for the tests and the session repository.
 */
const NOT_KEPT = /[^\p{L}\p{N}\p{M}@]/gu;

/** The label as it is saved and shown: NFKC and trimmed. */
export function cleanLoginLabel(label: string): string {
  return label.normalize('NFKC').trim();
}

/** The key two labels must share to name the same portal login. */
export function loginLabelKey(label: string): string {
  const lower = cleanLoginLabel(label).toLowerCase();
  return lower.replace(NOT_KEPT, '') || lower;
}
