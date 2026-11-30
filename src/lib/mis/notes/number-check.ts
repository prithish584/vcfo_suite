import type { Fact } from './facts';

/**
 * MIS — checks every number in a CFO note against the month's facts (wireframe E, step 5). Pure.
 * A number passes when some fact of the same kind equals it at the precision it is written in:
 * "₹97.7 L" passes for 97,67,385 (±0.05 lakh), "18.6%" for 18.63, "1,240 h" for 1,240.4. Amounts
 * are compared by size, so "lost ₹21.4 L" passes for an EBITDA of −21,40,635. A note with a number
 * no fact supports is marked failed and cannot be accepted until a person edits it.
 *
 * Not checked: years (2000–2100), and bare numbers below 32 with no unit (days of the month,
 * "two", "Q3"), which are words, not figures.
 */

type Unit = 'inr' | 'pct' | 'hours' | 'plain';
export type FoundNumber = { raw: string; value: number; unit: Unit; tolerance: number };

const NUMBER =
  /(?<![\w.])(₹|rs\.?\s?|inr\s?)?\s?([-−]?\d[\d,]*(?:\.\d+)?)\s?(crores?|cr\b|lakhs?|l\b|%|percentage points|points|pts|hours|hrs|h\b)?/gi;

export function findNumbers(text: string): FoundNumber[] {
  const out: FoundNumber[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const [raw, currency, digits, suffixRaw] = m;
    const suffix = (suffixRaw ?? '').toLowerCase();
    const clean = digits.replace(/,/g, '').replace('−', '-');
    const n = Number(clean);
    if (!Number.isFinite(n)) continue;
    const decimals = clean.includes('.') ? clean.split('.')[1].length : 0;
    const step = 10 ** -decimals;
    let unit: Unit = currency ? 'inr' : 'plain';
    let value = n;
    let tolerance = step / 2;
    if (/^(crores?|cr)$/.test(suffix)) {
      unit = 'inr';
      value = n * 1e7;
      tolerance = (step / 2) * 1e7;
    } else if (/^(lakhs?|l)$/.test(suffix)) {
      unit = 'inr';
      value = n * 1e5;
      tolerance = (step / 2) * 1e5;
    } else if (/^(%|percentage points|points|pts)$/.test(suffix)) {
      unit = 'pct';
    } else if (/^(hours|hrs|h)$/.test(suffix)) {
      unit = 'hours';
    }
    if (unit === 'plain' && Number.isInteger(n) && ((n >= 2000 && n <= 2100) || Math.abs(n) < 32)) continue;
    out.push({ raw: raw.trim(), value, unit, tolerance: Math.max(tolerance, 0.5) });
  }
  return out;
}

const KINDS: Record<Unit, Array<Fact['unit']>> = { inr: ['inr'], pct: ['pct'], hours: ['hours'], plain: ['inr', 'count', 'hours'] };

export function numberMatches(found: FoundNumber, facts: Fact[]): boolean {
  return facts.some((f) => {
    if (!KINDS[found.unit].includes(f.unit)) return false;
    const tol = found.tolerance + Math.abs(f.value) * 0.0005;
    return Math.abs(Math.abs(found.value) - Math.abs(f.value)) <= tol;
  });
}

export function checkNumbers(text: string, facts: Fact[]): { ok: boolean; unmatched: string[] } {
  const unmatched = findNumbers(text)
    .filter((n) => !numberMatches(n, facts))
    .map((n) => n.raw);
  return { ok: unmatched.length === 0, unmatched };
}
