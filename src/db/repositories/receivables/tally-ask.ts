import 'server-only';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { receivableImportBatches, receivableImportRows, tallyConnectors, tallySyncJobs } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isReceivablesStaffRole } from '@/lib/receivables/roles';
import { listMySheets } from './sheets';
import { num } from './shared';

/**
 * Ask VCFO's read of Tally (MEMORY-AND-AGENTS-PLAN Phase 3): what the last finished Sync from
 * Tally brought in, per sheet the caller may edit and per kind (sales or receipts). Tally itself
 * is never called; the vouchers are the rows that sync staged (`receivable_import_rows` of the
 * job's batch). Read-only. A role that cannot open receivables gets an empty list.
 */

export type TallySyncKind = 'sales' | 'receipts';

export interface TallyVoucherRow {
  /** new | changed | same | no_partner | matched | receipt. */
  kind: string;
  /** pending | approved | rejected | skipped: where the row stands in the approval panel. */
  status: string;
  invoiceNo: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  party: string;
  gstin: string | null;
  amountInr: number;
  receivedOn: string | null;
  receiptNo: string | null;
}

export interface TallySyncResult {
  sheetId: string;
  sheetName: string;
  clientOrgName: string;
  /** The Tally company the connector read, from the batch header or the connector. */
  tallyCompany: string | null;
  kind: TallySyncKind;
  from: string;
  to: string;
  /** When the sync finished (ISO). */
  syncedAt: string;
  vouchersRead: number;
  /** The staged rows; capped at `ROW_CAP`, `truncated` says when more exist. */
  rows: TallyVoucherRow[];
  truncated: boolean;
}

const ROW_CAP = 1000;

const dayOf = (value: unknown): string | null => (value == null ? null : String(value).slice(0, 10));

/**
 * The last finished Tally sync of each kind for every sheet the caller may edit, newest first.
 * `sheet` narrows to sheets whose name or client organisation contains the text.
 */
export async function listLastTallySyncs(ctx: AuthContext, opts: { sheet?: string | null; kind?: TallySyncKind | null } = {}): Promise<TallySyncResult[]> {
  if (!isReceivablesStaffRole(ctx.role)) return [];
  const wanted = opts.sheet?.trim().toLowerCase() || null;
  const sheets = (await listMySheets(ctx)).filter((s) => !wanted || s.name.toLowerCase().includes(wanted) || s.clientOrgName.toLowerCase().includes(wanted));
  if (sheets.length === 0) return [];

  const kinds: TallySyncKind[] = opts.kind ? [opts.kind] : ['sales', 'receipts'];
  const jobs = await db
    .select({ job: tallySyncJobs, batchCompany: receivableImportBatches.company, connectorCompany: tallyConnectors.tallyCompany })
    .from(tallySyncJobs)
    .leftJoin(receivableImportBatches, eq(receivableImportBatches.id, tallySyncJobs.batchId))
    .leftJoin(tallyConnectors, eq(tallyConnectors.id, tallySyncJobs.connectorId))
    .where(
      and(
        inArray(
          tallySyncJobs.sheetId,
          sheets.map((s) => s.id),
        ),
        eq(tallySyncJobs.status, 'done'),
        isNotNull(tallySyncJobs.finishedAt),
        inArray(tallySyncJobs.type, kinds),
      ),
    )
    .orderBy(desc(tallySyncJobs.finishedAt));

  // The newest finished job of each sheet and kind.
  const latest = new Map<string, (typeof jobs)[number]>();
  for (const j of jobs) {
    const key = `${j.job.sheetId}:${j.job.type}`;
    if (!latest.has(key)) latest.set(key, j);
  }

  const out: TallySyncResult[] = [];
  for (const { job, batchCompany, connectorCompany } of latest.values()) {
    const sheet = sheets.find((s) => s.id === job.sheetId)!;
    const rows = job.batchId
      ? await db
          .select()
          .from(receivableImportRows)
          .where(eq(receivableImportRows.batchId, job.batchId))
          .orderBy(asc(receivableImportRows.invoiceDate), asc(receivableImportRows.clientName))
          .limit(ROW_CAP + 1)
      : [];
    out.push({
      sheetId: sheet.id,
      sheetName: sheet.name,
      clientOrgName: sheet.clientOrgName,
      tallyCompany: batchCompany?.trim() || connectorCompany?.trim() || null,
      kind: job.type === 'receipts' ? 'receipts' : 'sales',
      from: dayOf(job.fromDate) ?? '',
      to: dayOf(job.toDate) ?? '',
      syncedAt: job.finishedAt!.toISOString(),
      vouchersRead: job.stats?.vouchers ?? rows.length,
      truncated: rows.length > ROW_CAP,
      rows: rows.slice(0, ROW_CAP).map((r) => ({
        kind: r.kind,
        status: r.status,
        invoiceNo: r.invoiceNo,
        invoiceDate: dayOf(r.invoiceDate),
        dueDate: dayOf(r.dueDate),
        party: r.clientName,
        gstin: r.gstin,
        amountInr: num(r.amountInr) ?? 0,
        receivedOn: dayOf(r.receivedOn),
        receiptNo: r.receiptNo,
      })),
    });
  }
  return out.sort((a, b) => b.syncedAt.localeCompare(a.syncedAt));
}
