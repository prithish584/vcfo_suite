import { coreName } from '@/lib/ask/data-router/lock';

/**
 * Which folder under `/Clients` belongs to a client. Names are compared without case, punctuation
 * and company suffixes ("Private Limited", "Pvt Ltd", "LLP"), so "Kestrel Analytics Pvt. Ltd." finds
 * the folder "Kestrel Analytics". An exact core-name match wins; otherwise a folder whose core name
 * contains the client's, or the other way round, counts when only one folder does. Anything else is
 * a question for the person, never a guess.
 */

export interface FolderOption {
  id: string;
  name: string;
}

export type FolderMatch<F extends FolderOption> =
  | { kind: 'one'; folder: F }
  | { kind: 'many'; options: F[] }
  | { kind: 'none' };

const MIN_PARTIAL = 4;

export function matchClientFolder<F extends FolderOption>(companyName: string, folders: readonly F[]): FolderMatch<F> {
  const want = coreName(companyName);
  if (!want) return { kind: 'none' };
  const exact = folders.filter((f) => coreName(f.name) === want);
  if (exact.length === 1) return { kind: 'one', folder: exact[0]! };
  if (exact.length > 1) return { kind: 'many', options: exact };
  const partial = folders.filter((f) => {
    const got = coreName(f.name);
    if (got.length < MIN_PARTIAL || want.length < MIN_PARTIAL) return false;
    return ` ${got} `.includes(` ${want} `) || ` ${want} `.includes(` ${got} `);
  });
  if (partial.length === 1) return { kind: 'one', folder: partial[0]! };
  if (partial.length > 1) return { kind: 'many', options: partial };
  return { kind: 'none' };
}

/** The core name with its spaces taken out, so "Web PT" and "WebPT" compare equal. */
const compact = (name: string) => coreName(name).replace(/\s+/g, '');

/** The Dice coefficient of two strings' letter pairs: 1 for the same string, 0 for nothing shared. */
function pairSimilarity(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const p = a.slice(i, i + 2);
    pairs.set(p, (pairs.get(p) ?? 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const p = b.slice(i, i + 2);
    const left = pairs.get(p) ?? 0;
    if (left > 0) {
      shared += 1;
      pairs.set(p, left - 1);
    }
  }
  return (2 * shared) / (a.length - 1 + (b.length - 1));
}

/**
 * How close a name is to the one asked for, from 0 to 1, on the same core names `matchClientFolder`
 * uses. 1 is the same core name; 0.95 the same letters with different spacing ("WebPT" and
 * "Web PT Pvt Ltd"); 0.85 a name that holds the other as whole words, the rule `matchClientFolder`
 * accepts; 0.8 one that holds the other's letters; anything else is the letter-pair similarity.
 */
export function nameSimilarity(wanted: string, candidate: string): number {
  const want = coreName(wanted);
  const got = coreName(candidate);
  if (!want || !got) return 0;
  if (want === got) return 1;
  const a = compact(wanted);
  const b = compact(candidate);
  if (a === b) return 0.95;
  if (matchClientFolder(wanted, [{ id: '', name: candidate }]).kind === 'one') return 0.85;
  if (Math.min(a.length, b.length) >= MIN_PARTIAL && (a.includes(b) || b.includes(a))) return 0.8;
  return Math.round(pairSimilarity(a, b) * 100) / 100;
}

/** The lowest similarity `rankSimilarNames` reports; below it a name is not a likely match. */
export const SIMILAR_MIN = 0.5;

/** Names close to `wanted`, best first, with their similarity. Ties keep the input order. */
export function rankSimilarNames<T>(wanted: string, items: readonly T[], nameOf: (item: T) => string, min = SIMILAR_MIN): Array<{ item: T; score: number }> {
  return items
    .map((item, index) => ({ item, index, score: nameSimilarity(wanted, nameOf(item)) }))
    .filter((r) => r.score >= min)
    .sort((x, y) => y.score - x.score || x.index - y.index)
    .map(({ item, score }) => ({ item, score }));
}
