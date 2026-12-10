import 'server-only';

import { createElement } from 'react';
import { preparedOnIST } from '@/lib/doc-kit';
import { renderDocPdf } from '@/lib/doc-kit/pdf';
import type { AuthContext } from '@/auth/guards';
import { getSuperFirmInsights } from '@/db/repositories/super-overview';
import { listProspects } from '@/db/repositories/prospects';
import { getFirmSettings } from '@/db/repositories/firm-settings';
import { firmDisplayName } from '@/lib/shell/brand';
import {
  buildPartnerReport,
  partnerReportFilename,
  pickReportMonth,
  type PartnerReportParams,
  type ReportExtras,
  type ReportSchedule,
} from './partner-report';
import { PartnerReportDocument } from './partner-report-document';
import { partnerReportCsv, partnerReportCsvFilename } from './partner-report-csv';

/**
 * Render the partner report PDF for the caller (G-21).
 *
 * The data is read through `getSuperFirmInsights(ctx)`, the same scoped repository read the
 * Reports page uses, so the PDF matches the screen. Returns null when the month asked for is
 * outside the twelve months the insights hold.
 */
/** The prospects and the COI target behind the six numbers, read as the page reads them. */
async function loadReportExtras(ctx: AuthContext): Promise<ReportExtras> {
  const [prospects, settings] = await Promise.all([listProspects(ctx), getFirmSettings(ctx)]);
  return { prospects, targetDays: settings.serviceTargets.daysToCoi };
}

export async function renderPartnerReportPdf(
  ctx: AuthContext,
  params: PartnerReportParams,
  opts: { schedule?: ReportSchedule; now?: Date } = {},
): Promise<{ pdf: Buffer; filename: string; monthLabel: string } | null> {
  const now = opts.now ?? new Date();
  const insights = await getSuperFirmInsights(ctx, now);
  const month = pickReportMonth(insights, params, { schedule: opts.schedule });
  if (!month) return null;
  const data = buildPartnerReport(insights, month, now, await loadReportExtras(ctx));
  const pdf = await renderDocPdf(
    createElement(PartnerReportDocument, { data, firmName: firmDisplayName(), preparedOn: preparedOnIST(new Date(insights.generatedAt)) }),
  );
  return { pdf, filename: partnerReportFilename(data.monthLabel), monthLabel: data.monthLabel };
}

/**
 * The same report as a CSV file that Excel opens (P-225), read the same way as the PDF.
 * Returns null when the month asked for is outside the insights.
 */
export async function renderPartnerReportCsv(
  ctx: AuthContext,
  params: PartnerReportParams,
  opts: { schedule?: ReportSchedule; now?: Date } = {},
): Promise<{ csv: Buffer; filename: string; monthLabel: string } | null> {
  const now = opts.now ?? new Date();
  const insights = await getSuperFirmInsights(ctx, now);
  const month = pickReportMonth(insights, params, { schedule: opts.schedule });
  if (!month) return null;
  const data = buildPartnerReport(insights, month, now, await loadReportExtras(ctx));
  const csv = partnerReportCsv(data, { firmName: firmDisplayName(), preparedOn: preparedOnIST(new Date(insights.generatedAt)) });
  return { csv: Buffer.from(csv, 'utf8'), filename: partnerReportCsvFilename(data.monthLabel), monthLabel: data.monthLabel };
}
