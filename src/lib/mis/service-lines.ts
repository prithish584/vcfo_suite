import type { ServiceLine, ServiceLineKind } from './model';

/**
 * MIS — Summit's four service lines (named SBC's until 10 Dec 2026) (owner, 1 Dec 2026: "Business Support Services, Talent Acquisition, RE
 * (real estate), Consulting"). A new book starts with these four and the Corporate overhead pool;
 * a book set up before then gets them from "Use Summit's four lines" in the Service lines dialog.
 * Pure.
 */

export type LineDraft = { code: string; name: string; kind: ServiceLineKind; sort: number; active?: boolean };

export const STANDARD_SERVICE_LINES: LineDraft[] = [
  { code: 'BSS', name: 'Business Support Services', kind: 'line', sort: 0 },
  { code: 'TA', name: 'Talent Acquisition', kind: 'line', sort: 1 },
  { code: 'RE', name: 'Real Estate', kind: 'line', sort: 2 },
  { code: 'Consulting', name: 'Consulting', kind: 'line', sort: 3 },
];

/** Where corporate overheads (and back-office staff) sit before they are spread over the lines. */
export const CORPORATE_POOL: LineDraft = { code: 'Corporate', name: 'Corporate', kind: 'overhead_pool', sort: 9 };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The book's lines moved onto the standard four: a saved line whose code or name matches one of
 * them takes its name and order (its code stays, because lines are saved by code); a standard line
 * the book lacks is added; any other revenue line is retired (`active: false`), which keeps its
 * history but takes it out of the pickers. Overhead pools are kept as they are.
 */
export function withStandardLines(existing: Array<Pick<ServiceLine, 'code' | 'name' | 'kind' | 'sort'>>): Array<LineDraft & { retired: boolean; added: boolean }> {
  const used = new Set<string>();
  const out: Array<LineDraft & { retired: boolean; added: boolean }> = [];
  for (const std of STANDARD_SERVICE_LINES) {
    const hit = existing.find((e) => !used.has(e.code) && (same(e.code, std.code) || same(e.name ?? '', std.name)));
    if (hit) used.add(hit.code);
    out.push({ ...std, code: hit?.code ?? std.code, active: true, retired: false, added: !hit });
  }
  for (const e of existing) {
    if (used.has(e.code)) continue;
    const pool = e.kind === 'overhead_pool';
    out.push({ code: e.code, name: e.name, kind: e.kind, sort: pool ? e.sort : 10 + e.sort, active: pool, retired: !pool, added: false });
  }
  return out;
}
