import { filingStatus, type FilingRow } from '@/lib/compliance/filings';
import { areaOf } from '@/lib/client-portal/compliances';
import type { ServiceLineId } from '@/lib/compliance/service-line-ids';

/**
 * SERVICE LINES — the firm's lines of work, as the CEO reads them on the dashboard and under
 * Compliances in the side menu (Dec 2026). Each compliance (`compliance_obligations`) belongs
 * to exactly one line, worked out from its authority and its name; nothing is stored.
 *
 * Income tax is split in two because the firm runs it as two lines: Corporate tax (advance
 * tax, the return, tax audit, transfer pricing, SFT) and TDS and TCS (payments, the quarterly
 * statements and the certificates).
 *
 * Pure logic: no imports from the database or the UI.
 */

export { SERVICE_LINE_IDS, type ServiceLineId } from '@/lib/compliance/service-line-ids';

export interface ServiceLine {
  id: ServiceLineId;
  /** Short label for the menu and the dashboard tile. */
  label: string;
  /** One line on what it covers. */
  covers: string;
}

export const SERVICE_LINES: readonly ServiceLine[] = [
  { id: 'gst', label: 'GST', covers: 'GSTR-1, GSTR-3B, GSTR-9, GSTR-9C' },
  { id: 'corporate-tax', label: 'Corporate tax', covers: 'Advance tax, ITR, tax audit, transfer pricing' },
  { id: 'tds', label: 'TDS and TCS', covers: 'TDS payment, 24Q, 26Q, 27Q, 27EQ, Form 16' },
  { id: 'roc', label: 'ROC / MCA', covers: 'AOC-4, MGT-7, DIR-3 KYC, DPT-3, MSME-1, LLP forms' },
  { id: 'payroll', label: 'Payroll and labour', covers: 'PF, ESI, PT, NPS, LWF, labour returns' },
  { id: 'fema', label: 'FEMA and RBI', covers: 'FLA, APR, STPI, Softex, IEC' },
];

const IDS = new Set<string>(SERVICE_LINES.map((l) => l.id));

export function isServiceLineId(value: string | null | undefined): value is ServiceLineId {
  return typeof value === 'string' && IDS.has(value);
}

export function serviceLine(id: ServiceLineId): ServiceLine {
  return SERVICE_LINES.find((l) => l.id === id)!;
}

/** TDS and TCS work inside the income-tax authority, by obligation id or name. */
const TDS_NAME = /\b(TDS|TCS)\b|Form\s*16|\b2[4-7]Q\b|27EQ|Form\s*131/i;
const TDS_ID = /^it-(tds|tcs)-|^it-form-16$/;

const PAYROLL_AUTHORITIES = new Set(['EPFO', 'ESIC', 'PT', 'PFRDA', 'LABOUR', 'LWF']);
const FEMA_AUTHORITIES = new Set(['RBI', 'FEMA', 'STPI', 'DGFT', 'SEZ']);

/** The service line one compliance belongs to. */
export function serviceLineOf(row: {
  obligationId?: string | null;
  authority: string;
  /** `compliance_obligations.compliance_area` ("Income Tax", "Labour Laws"…). */
  compliance?: string | null;
  particular?: string | null;
}): ServiceLineId {
  const authority = row.authority.trim().toUpperCase();
  const name = row.particular ?? '';
  const id = row.obligationId ?? '';
  if (authority === 'GST') return 'gst';
  if (authority === 'MCA' || authority === 'ROC') return 'roc';
  if (PAYROLL_AUTHORITIES.has(authority)) return 'payroll';
  if (FEMA_AUTHORITIES.has(authority)) return 'fema';
  if (authority === 'IT' || authority === 'INCOME TAX' || authority === 'CBDT') {
    return TDS_ID.test(id) || TDS_NAME.test(name) ? 'tds' : 'corporate-tax';
  }
  // Anything else (an admin-added authority): fall back to the compliance area, as the portal does.
  switch (areaOf(row.authority, row.compliance ?? '')) {
    case 'GST':
      return 'gst';
    case 'IT':
      return TDS_NAME.test(name) ? 'tds' : 'corporate-tax';
    case 'PAY':
      return 'payroll';
    case 'FEMA':
      return 'fema';
    default:
      return 'roc';
  }
}

export interface ServiceLineSummary {
  line: ServiceLine;
  /** Filing periods of this line in view (filed or not). */
  total: number;
  overdue: number;
  dueSoon: number;
  upcoming: number;
  filed: number;
  /** Distinct clients with at least one period of this line. */
  clients: number;
  /** Distinct compliances (obligations) of this line in view. */
  compliances: number;
}

/** One summary per line, in menu order, counted over the register rows the caller may see. */
export function summariseServiceLines(rows: readonly FilingRow[], now: Date): ServiceLineSummary[] {
  const acc = new Map<ServiceLineId, { counts: Record<'overdue' | 'due-soon' | 'upcoming' | 'filed', number>; clients: Set<string>; obligations: Set<string> }>();
  for (const l of SERVICE_LINES) {
    acc.set(l.id, { counts: { overdue: 0, 'due-soon': 0, upcoming: 0, filed: 0 }, clients: new Set(), obligations: new Set() });
  }
  for (const row of rows) {
    const a = acc.get(serviceLineOf(row))!;
    a.counts[filingStatus(row, now)] += 1;
    a.clients.add(row.engagementId);
    a.obligations.add(row.obligationId);
  }
  return SERVICE_LINES.map((line) => {
    const a = acc.get(line.id)!;
    return {
      line,
      total: a.counts.overdue + a.counts['due-soon'] + a.counts.upcoming + a.counts.filed,
      overdue: a.counts.overdue,
      dueSoon: a.counts['due-soon'],
      upcoming: a.counts.upcoming,
      filed: a.counts.filed,
      clients: a.clients.size,
      compliances: a.obligations.size,
    };
  });
}

/** Register rows of one line; `null` keeps every row. */
export function rowsInServiceLine<T extends { obligationId?: string | null; authority: string; compliance?: string | null; particular?: string | null }>(
  rows: readonly T[],
  line: ServiceLineId | null,
): T[] {
  return line ? rows.filter((r) => serviceLineOf(r) === line) : [...rows];
}

/** The Obligations page of one line, under a shell's `…/compliances` root. */
export function serviceLineHref(compliancesRoot: string, line: ServiceLineId): string {
  return `${compliancesRoot}/obligations?line=${line}`;
}
