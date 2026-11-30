import type { MisSnapshot } from './model';

/**
 * MIS — what changed between two published versions of a month (the Versions tab's "Compare with
 * previous"). Pure. Lists the headline figures and each service line's EBITDA that moved by a
 * rupee or more, and the accepted notes added or removed.
 */

export type FigureChange = { label: string; before: number; after: number; change: number };
export type VersionDiff = { figures: FigureChange[]; notesAdded: string[]; notesRemoved: string[] };

export function compareSnapshots(before: MisSnapshot, after: MisSnapshot): VersionDiff {
  const figures: FigureChange[] = [];
  const add = (label: string, a: number, b: number) => {
    if (Math.abs(b - a) >= 1) figures.push({ label, before: a, after: b, change: b - a });
  };
  const s0 = before.statement;
  const s1 = after.statement;
  add('Revenue', s0.revenue, s1.revenue);
  add('Direct costs', s0.direct, s1.direct);
  add('Overheads', s0.directOverheads + s0.corporateOverheads, s1.directOverheads + s1.corporateOverheads);
  add('EBITDA', s0.ebitda, s1.ebitda);
  add('PAT', s0.pat, s1.pat);
  add('Cash & bank', s0.cashClosing, s1.cashClosing);
  const old = new Map(s0.lines.map((l) => [l.serviceLineId, l]));
  for (const l of s1.lines) add(`${l.name} EBITDA`, old.get(l.serviceLineId)?.ebitda ?? 0, l.ebitda);
  add('Staff cost (entomo)', before.salary?.gross ?? 0, after.salary?.gross ?? 0);
  const n0 = new Set(before.notes.map((n) => n.text));
  const n1 = new Set(after.notes.map((n) => n.text));
  return { figures, notesAdded: [...n1].filter((t) => !n0.has(t)), notesRemoved: [...n0].filter((t) => !n1.has(t)) };
}
