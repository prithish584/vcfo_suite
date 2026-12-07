'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { chartKindFor, chartKindsFor, exportQuery, SECTION_KEYS, SECTION_TITLES, type MisChartKind, type MisCharts, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { ChartTypeSelect, ViewSelect } from './dashboard/SectionChart';

/**
 * The MIS Export panel (owner, 2 Dec 2026). A PDF cannot change after it is downloaded, so before
 * downloading the user picks, for each of the three sections, the "Chart view" (what is measured)
 * and the "Chart type" (donut, bar or line), and the format: the PDF, the Excel report or both.
 * The choices start from what the dashboard shows (`useMisViews`) but live only in this panel, so
 * changing them here never changes the dashboard. When a view changes, its chart type keeps the
 * user's choice if the new view allows it and otherwise falls back to the view's natural type
 * (`chartKindFor`), so the selection is always one the export route can draw.
 */

export type ExportFormat = 'pdf' | 'excel' | 'both';

const FORMATS: Array<{ value: ExportFormat; label: string }> = [
  { value: 'pdf', label: 'PDF' },
  { value: 'excel', label: 'Excel' },
  { value: 'both', label: 'Both' },
];

/** Every section's chart type, filled in: the dashboard's choice when it suits the view, else the view's natural type. */
export function fullCharts(views: MisViews, charts: Partial<MisCharts>): MisCharts {
  return { org: chartKindFor('org', views.org, charts.org), clients: chartKindFor('clients', views.clients, charts.clients), lines: chartKindFor('lines', views.lines, charts.lines) };
}

export interface ExportDialogProps {
  onOpenChange: (open: boolean) => void;
  /** "Apr-26": shown in the title. */
  monthName: string;
  /** The dashboard's current choices, used as the starting point. */
  initialViews: MisViews;
  initialCharts: Partial<MisCharts>;
  /** The latest published version's number, when there is one. */
  latestSeq?: number;
  /** The number the next saved version gets. */
  next: number;
  /** Why a new version cannot be saved, or null when it can. */
  why: string | null;
  saving: boolean;
  onDownload: (format: ExportFormat, query: string) => void;
  onSave: (format: ExportFormat, query: string, note: string) => void;
  /**
   * A month under the close (owner, 7 Dec 2026): the files draw the month report, with no version
   * to save, so the panel offers one Download. The line says where the month stands.
   */
  report?: { status: string } | null;
}

/**
 * Rendered only while open (PublishBar mounts it on "Export"), so every opening starts again from
 * the dashboard's current choices.
 */
export function ExportDialog({ onOpenChange, monthName, initialViews, initialCharts, latestSeq, next, why, saving, onDownload, onSave, report = null }: ExportDialogProps) {
  const [views, setViews] = useState<MisViews>(initialViews);
  const [charts, setCharts] = useState<MisCharts>(() => fullCharts(initialViews, initialCharts));
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [note, setNote] = useState('');
  const canPublish = !why && !report;
  const hasLatest = latestSeq !== undefined && !report;
  const query = exportQuery(views, charts);

  const changeView = <K extends MisSectionKey>(section: K, view: MisViews[K]) => {
    setViews((v) => ({ ...v, [section]: view }));
    setCharts((c) => ({ ...c, [section]: chartKindFor(section, view, c[section]) }));
  };
  const changeChart = (section: MisSectionKey, kind: MisChartKind) => setCharts((c) => ({ ...c, [section]: kind }));

  return (
    <Modal
      open
      onOpenChange={onOpenChange}
      title={`Export ${monthName}`}
      sub={
        report
          ? report.status
          : canPublish
          ? `Save as v${next} freezes this month and downloads it.${hasLatest ? ` Download v${latestSeq} gives the latest version as it is.` : ''}`
          : hasLatest
            ? `Downloads v${latestSeq}, the latest published version.`
            : undefined
      }
      footer={
        <>
          {report ? <Button onClick={() => onDownload(format, query)}>Download</Button> : null}
          {hasLatest ? (
            <Button variant={canPublish ? 'secondary' : 'default'} onClick={() => onDownload(format, query)} disabled={saving}>
              {`Download v${latestSeq}`}
            </Button>
          ) : null}
          {canPublish ? (
            <Button onClick={() => onSave(format, query, note)} disabled={saving}>
              {saving ? 'Saving…' : `Save as v${next} and download`}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-[13px] text-ink-muted">Pick how each section is drawn in the PDF.</p>
        <div className="flex flex-col divide-y divide-line-soft rounded-md border border-line">
          {SECTION_KEYS.map((section) => (
            <div key={section} className="flex flex-col gap-2 px-3 py-2.5">
              <p className="text-[13px] font-medium text-ink">{SECTION_TITLES[section]}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <ViewSelect section={section} value={views[section]} onChange={(v) => changeView(section, v)} label={SECTION_TITLES[section]} />
                <ChartTypeSelect kinds={chartKindsFor(section, views[section])} value={charts[section]} onChange={(k) => changeChart(section, k)} label={SECTION_TITLES[section]} />
              </div>
            </div>
          ))}
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink">Format</p>
          <RadioGroup value={format} onValueChange={(v) => setFormat(v as ExportFormat)} aria-label="Format" className="flex flex-wrap gap-4">
            {FORMATS.map((f) => (
              <div key={f.value} className="flex items-center gap-2">
                <RadioGroupItem value={f.value} id={`mis-export-${f.value}`} />
                <Label htmlFor={`mis-export-${f.value}`}>{f.label}</Label>
              </div>
            ))}
          </RadioGroup>
        </div>
        {report ? null : canPublish ? (
          <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
            What changed (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} className="h-control-md rounded-md border-1.5 border-line-strong bg-surface-raised px-2.5 text-[14px]" />
          </label>
        ) : (
          <p className="text-[13px] text-ink-muted">{`${why}, so a new version cannot be saved here.`}</p>
        )}
      </div>
    </Modal>
  );
}
