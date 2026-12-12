import { normalizeLabel } from '../field-catalog/rules';

/**
 * Words that come before a person's name and are not part of it. A KYC sheet often has a "Title" or
 * "Salutation" column, and a reader may write "Mr. John" for John Warden. Without this list "Mr" was
 * taken as a first name, so one director became two (the 11-from-4 directors bug, Dec 2026).
 */
const TITLES: ReadonlySet<string> = new Set([
  'mr',
  'mrs',
  'ms',
  'miss',
  'mx',
  'dr',
  'prof',
  'professor',
  'shri',
  'sri',
  'shree',
  'smt',
  'shrimati',
  'kumari',
  'kum',
  'km',
  'master',
  'sir',
  'madam',
  'late',
  'ca',
  'cs',
  'adv',
  'er',
]);

/** The words of a person's name, in lower case, without punctuation or the titles in front. */
export function nameWords(raw: string | null | undefined): string[] {
  const words = normalizeLabel(raw ?? '').split(' ').filter(Boolean);
  let start = 0;
  // Keep at least one word: a person called only "Sir" stays "sir".
  while (start < words.length - 1 && TITLES.has(words[start]!)) start += 1;
  return words.slice(start);
}

/** The name without its titles, as the person wrote it ("Mr. John Warden" gives "John Warden"). */
export function stripTitles(raw: string): string {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  let start = 0;
  while (start < parts.length - 1 && TITLES.has(normalizeLabel(parts[start]!))) start += 1;
  return parts.slice(start).join(' ');
}

/**
 * How sure it is that two spellings are one person.
 *
 * - `same`: first and last names agree ("Asha Rao", "Asha K Rao"), or the same words in another
 *   order ("Kiran Mehta Prakash", "Kiran Prakash Mehta"), titles and case left out ("Mr. JOHN
 *   WARDEN" is "John Warden").
 * - `likely`: one side is part of the other. A single name that is the other's first or last name
 *   ("Mr. John" and "John Warden"), an initial for the first name ("J. Warden", "John Warden"), or
 *   every word of one inside the other ("Warden John Michael", "John Warden").
 *   A likely match is used only when it is the one candidate, and the card says so.
 * - `no`: anything else.
 */
export function personMatch(a: string | null | undefined, b: string | null | undefined): 'same' | 'likely' | 'no' {
  const [x, y] = [nameWords(a), nameWords(b)];
  if (x.length === 0 || y.length === 0) return 'no';
  if (x.length === 1 && y.length === 1) return x[0] === y[0] ? 'same' : 'no';
  if (x.length >= 2 && y.length >= 2) {
    if (x[0] === y[0] && x.at(-1) === y.at(-1)) return 'same';
    const [wordsX, wordsY] = [new Set(x), new Set(y)];
    if (wordsX.size === wordsY.size && [...wordsX].every((word) => wordsY.has(word))) return 'same';
    // "J Warden" and "John Warden": the same last name and a first initial.
    const initial = (word: string) => word.length === 1;
    if (x.at(-1) === y.at(-1) && (initial(x[0]!) || initial(y[0]!)) && x[0]![0] === y[0]![0]) return 'likely';
    // A passport writes the surname first and adds a middle name: "Warden John Michael".
    const [shorter, longer] = wordsX.size <= wordsY.size ? [wordsX, wordsY] : [wordsY, wordsX];
    if ([...shorter].every((word) => longer.has(word))) return 'likely';
    return 'no';
  }
  // One side is a single word: it may be the other's first or last name.
  const [single, full] = x.length === 1 ? [x[0]!, y] : [y[0]!, x];
  if (single.length < 2) return 'no';
  return single === full[0] || single === full.at(-1) ? 'likely' : 'no';
}

/** True only when the two spellings are surely one person (see `personMatch`). */
export function samePerson(a: string, b: string): boolean {
  return personMatch(a, b) === 'same';
}

/** A whole name split into first, middle and last, with its titles left out. */
export function splitFullName(raw: string): { first: string; middle: string; last: string } {
  const parts = stripTitles(raw).split(/\s+/).filter(Boolean);
  return {
    first: parts[0] ?? '',
    middle: parts.slice(1, -1).join(' '),
    last: parts.length > 1 ? parts.at(-1)! : '',
  };
}
