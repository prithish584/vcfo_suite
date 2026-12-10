import { AREA_LABEL, FILING_OF, statusOf, type PortalFiling } from '@/lib/client-portal/compliances';
import { FILING_WORD } from '@/lib/compliance/spectrum-status';
import type { ReportRow } from './filing-report';

/** The client portal's register rows as report rows. */
export function portalReportRows(rows: readonly PortalFiling[], today: string): ReportRow[] {
  return rows.map((r) => ({
    dueDate: r.dueDate.slice(0, 10),
    client: r.companyName,
    area: AREA_LABEL[r.area],
    filing: r.name,
    period: r.period,
    frequency: r.freqLabel,
    filedOn: r.filedOn ? r.filedOn.slice(0, 10) : null,
    reference: r.acknowledgementNo?.trim() || null,
    status: FILING_WORD[FILING_OF[statusOf(r, today)]],
    proofFiles: r.proofCount,
  }));
}
