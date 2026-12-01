import type { Kpis, Statement } from './model';

/** MIS — the dashboard's headline figures, with last month's beside them when known. Pure. */
export function computeKpis(current: Statement, previous: Statement | null): Kpis {
  const pick = (s: Statement) => ({ revenue: s.revenue, ebitda: s.ebitda, ebitdaPct: s.ebitdaPct, pat: s.pat, cashClosing: s.cashClosing });
  return { ...pick(current), previous: previous ? pick(previous) : null };
}
