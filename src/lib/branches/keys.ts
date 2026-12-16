/**
 * Scope keys name what a filing belongs to: '' is the company, `st:XX` one state's own copy (its
 * GSTIN, its professional tax) and `br:<branch id>` one branch's own copy (its labour registers).
 * The same string is `compliance_instances.branch_key`, `branch_scope.scope_key` and
 * `branch_registrations.scope_key`.
 */
export const COMPANY_KEY = '';

export function stateKey(stateCode: string): string {
  return `st:${stateCode.toUpperCase()}`;
}

export function branchKey(branchId: string): string {
  return `br:${branchId}`;
}

export type ParsedKey = { kind: 'company' } | { kind: 'state'; stateCode: string } | { kind: 'branch'; branchId: string };

/** What a key names, or null for one that is not a key. */
export function parseKey(key: string | null | undefined): ParsedKey | null {
  if (!key) return { kind: 'company' };
  if (/^st:[A-Z]{2}$/.test(key)) return { kind: 'state', stateCode: key.slice(3) };
  if (/^br:[0-9a-f-]{36}$/i.test(key)) return { kind: 'branch', branchId: key.slice(3) };
  return null;
}

/** Whether a key is a well-formed state or branch key (not the company). */
export function isScopeKey(key: string): boolean {
  const parsed = parseKey(key);
  return parsed !== null && parsed.kind !== 'company';
}
