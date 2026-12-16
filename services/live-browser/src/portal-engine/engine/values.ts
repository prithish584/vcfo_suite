/**
 * Profile values for recipe fields. A key path such as `company.proposedNames.0` is read from the
 * profile and passed through the field's transform. An absent value is reported as missing and
 * never replaced by a default or a guess.
 */
import type { RecipeField, RecipeTransform } from '../shared/types';

/**
 * Names that reach an object's prototype instead of its data. A key path that holds one of them
 * is refused, so a client-supplied key can never read or change `Object.prototype` (LB-03).
 */
const PROTOTYPE_NAMES: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** Splits `company.proposedNames[0]` into its parts, or null when a part names the prototype. */
export function pathParts(path: string): string[] | null {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  return parts.some((p) => PROTOTYPE_NAMES.has(p)) ? null : parts;
}

/** True when `obj` holds `key` itself, not through its prototype (an array's `length` is not data). */
export function hasOwnData(obj: unknown, key: string): boolean {
  if (obj == null || typeof obj !== 'object') return false;
  if (Array.isArray(obj) && !/^\d+$/.test(key)) return false;
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Reads `company.proposedNames[0]` (Suite's form) or `company.proposedNames.0`. Every step must be
 * the object's own key, so inherited names such as `toString` read as missing.
 */
export function getPath(obj: unknown, path: string): unknown {
  const parts = pathParts(path);
  if (!parts) return undefined;
  let cur: unknown = obj;
  for (const part of parts) {
    if (!hasOwnData(cur, part)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function applyTransform(raw: unknown, transform: RecipeTransform = 'none'): string | undefined {
  if (raw == null || raw === '') return undefined;
  switch (transform) {
    case 'upper':
      return String(raw).toUpperCase();
    case 'date':
      return toMcaDate(String(raw));
    case 'amount': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s₹]/g, ''));
      return Number.isFinite(n) ? String(n) : undefined;
    }
    case 'yesNo':
      if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
      if (/^(yes|y|true)$/i.test(String(raw))) return 'Yes';
      if (/^(no|n|false)$/i.test(String(raw))) return 'No';
      return undefined;
    case 'nicDivision': {
      const m = /^(\d{2})/.exec(String(raw).trim());
      return m ? m[1] : undefined;
    }
    default:
      return typeof raw === 'object' ? undefined : String(raw);
  }
}

export function valueFor(profile: Record<string, unknown> | undefined, field: RecipeField): string | undefined {
  return applyTransform(getPath(profile, field.path ?? field.key), field.transform);
}

const pad2 = (n: string) => n.padStart(2, '0');

/**
 * MCA's date shape, DD/MM/YYYY, from `YYYY-MM-DD` (with or without a time), `YYYY/MM/DD`,
 * `DD/MM/YYYY`, `DD-MM-YYYY` or `DD.MM.YYYY`. Anything else, or an impossible day or month, is
 * undefined: a date is never guessed.
 */
export function toMcaDate(input: string): string | undefined {
  const s = input.trim();
  let d: string, m: string, y: string;
  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(s);
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (ymd) [, y, m, d] = ymd as unknown as [string, string, string, string];
  else if (dmy) [, d, m, y] = dmy as unknown as [string, string, string, string];
  else return undefined;
  const dn = Number(d);
  const mn = Number(m);
  if (mn < 1 || mn > 12 || dn < 1 || dn > 31) return undefined;
  return `${pad2(d)}/${pad2(m)}/${y}`;
}
