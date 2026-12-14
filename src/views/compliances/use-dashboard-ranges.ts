'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { filingsQueryOptions, type FilingsResponse } from '@/hooks/use-filings';
import { rowsInFinancialYear } from '@/lib/compliance/filings';
import type { DashRanges, YearRows } from '@/lib/compliance/filing-report/filing-dashboard';
import { rowsForCompany, rowsInScope, type ComplianceScope } from '@/views/compliances/compliance-scope';
import { toReportRows } from '@/views/compliances/filings-export';

/**
 * The From / To ranges of the Filings dashboard panels (owner, 14 Dec 2026). The ranges belong to
 * the financial year in view: moving to another year starts again from the whole year. When the
 * Annual range reaches back into earlier years, their filings are loaded here, scoped like the page.
 */
export function useDashboardRanges({
  fyStartYear,
  companyId,
  narrowedTo,
  includeStatutory,
  now,
}: {
  fyStartYear: number;
  companyId: string;
  narrowedTo: ComplianceScope['narrowedTo'];
  /** False on the Non-statutory tab, where the dashboard shows no filings. */
  includeStatutory: boolean;
  now: Date;
}) {
  const [state, setState] = useState<{ fy: number; ranges: DashRanges }>({ fy: fyStartYear, ranges: {} });
  const ranges = useMemo(() => (state.fy === fyStartYear ? state.ranges : {}), [state, fyStartYear]);
  const setRanges = useCallback((next: DashRanges) => setState({ fy: fyStartYear, ranges: next }), [fyStartYear]);

  const years = useMemo(() => {
    const y = ranges.yearly;
    if (!y || !includeStatutory) return [];
    const out: number[] = [];
    for (let fy = Number(y.from); fy <= Number(y.to); fy += 1) if (fy !== fyStartYear) out.push(fy);
    return out;
  }, [ranges.yearly, includeStatutory, fyStartYear]);

  const combine = useCallback((results: UseQueryResult<FilingsResponse>[]) => ({ data: results.map((r) => r.data), pending: results.some((r) => r.isPending) }), []);
  const loaded = useQueries({ queries: years.map((fy) => filingsQueryOptions({ fyStartYear: fy })), combine });

  const otherYears = useMemo<YearRows[]>(
    () =>
      years.map((fy, i) => {
        const rows = loaded.data[i]?.rows ?? [];
        return { fyStart: fy, rows: toReportRows(rowsForCompany(rowsInFinancialYear(rowsInScope(rows, { narrowedTo }), fy), companyId), now) };
      }),
    [years, loaded.data, narrowedTo, companyId, now],
  );

  return { ranges, setRanges, otherYears, loadingYears: loaded.pending };
}
