'use client';

import { downloadFile } from '@/lib/open-file';
import { useState, type ReactNode } from 'react';
import { ChevronDown, Download, FileDown, Upload } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { WarnNote } from '@/components/ui/warn-note';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { Label } from '@/components/ui/label';
import { FilterSelect } from '@/components/ui/native-select';
import { useStatutoryCalendarImport } from '@/hooks/use-statutory-calendar';
import { fyBounds } from '@/lib/statutory-calendar/fy';
import type { StatutoryCalendarImportResponse, StatutoryCalendarResponse } from '@/lib/statutory-calendar/types';
import { toastSuccess } from '@/lib/toast-errors';

const TEMPLATE_URL = '/api/statutory-calendar/template';
const ERRORS_SHOWN = 40;

const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The admin's two calendar actions: download the Excel template, and import a filled one for a
 * financial year. Importing is two steps. "Check file" reads the sheet and lists every problem by
 * Excel row; "Publish" is enabled only for a clean file and replaces that year's calendar.
 */
export function StatutoryCalendarImport({
  data,
  onPublished,
  extraItems,
}: {
  /** GET /api/statutory-calendar: the years the server accepts, the years with a calendar, this year. */
  data: Pick<StatutoryCalendarResponse, 'importableYears' | 'years' | 'currentFy'>;
  onPublished: (fy: string) => void;
  /** More menu items under a line, such as Export to Excel. */
  extraItems?: ReactNode;
}) {
  const importableYears = data.importableYears;
  /** The dialog opens on the first coming year with no calendar, else on next year. */
  const withCalendar = new Set(data.years.map((y) => y.fy));
  const defaultYear =
    importableYears.find((key) => key > data.currentFy && !withCalendar.has(key)) ??
    importableYears.find((key) => key > data.currentFy) ??
    data.currentFy;
  /** The newest year with a calendar, offered as a filled template to start from. */
  const sourceYear = data.years[0]?.fy ?? null;
  const [open, setOpen] = useState(false);
  const [fy, setFy] = useState(defaultYear);
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const [result, setResult] = useState<StatutoryCalendarImportResponse | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const importFile = useStatutoryCalendarImport();

  const reset = () => {
    setFile(null);
    setResult(null);
    setFailure(null);
    setInputKey((k) => k + 1);
  };

  const openDialog = () => {
    setFy(importableYears.includes(defaultYear) ? defaultYear : importableYears[0]);
    reset();
    setOpen(true);
  };

  const run = (publish: boolean) => {
    if (!file) return;
    setFailure(null);
    importFile.mutate(
      { file, fy, publish },
      {
        onSuccess: (body) => {
          setResult(body);
          if (body.published) {
            toastSuccess(`${body.fy.label} calendar published`, plural(body.summary.total, 'deadline'));
            setOpen(false);
            onPublished(body.fy.key);
          }
        },
        onError: (err) => setFailure(err instanceof Error ? err.message : 'The file could not be checked. Try again.'),
      },
    );
  };

  const clean = result != null && result.errors.length === 0 && result.fy.key === fy;
  const busy = importFile.isPending;
  // Why Check file is off: the Excel file is the one thing still missing.
  const checkBlocker = firstBlocker([{ when: !file, reason: 'Choose the Excel file', to: 'stat-import-file' }]);

  return (
    <>
      {/* One "Calendar file" menu instead of a row of buttons (owner, 12 Nov 2026: toolbar idea A). */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" className="h-8">
            Calendar file
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[250px]">
          {/* Saved without leaving the page; a failure is a toast. */}
          <DropdownMenuItem onSelect={() => void downloadFile(TEMPLATE_URL)} className="flex items-start gap-2.5">
            <Download className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
            <span>
              Download template
              <span className="block text-[12px] text-ink-muted">Blank, to fill in a new year</span>
            </span>
          </DropdownMenuItem>
          {sourceYear ? (
            <DropdownMenuItem
              onSelect={() => void downloadFile(`${TEMPLATE_URL}?fy=${encodeURIComponent(sourceYear)}`)}
              className="flex items-start gap-2.5"
            >
              <FileDown className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
              <span>
                Download {fyBounds(sourceYear).label}
                <span className="block text-[12px] text-ink-muted">The template filled in, to start from</span>
              </span>
            </DropdownMenuItem>
          ) : null}
          {/* The dialog opens after the menu has closed, so focus moves into it cleanly. */}
          <DropdownMenuItem onSelect={() => setTimeout(openDialog, 0)} className="flex items-start gap-2.5">
            <Upload className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
            <span>
              Import calendar
              <span className="block text-[12px] text-ink-muted">Replace a financial year</span>
            </span>
          </DropdownMenuItem>
          {extraItems ? (
            <>
              <DropdownMenuSeparator />
              {extraItems}
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Modal
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
        title="Import statutory calendar"
        description="Pick the year and the Excel file, check, then publish."
        size="lg"
        footer={
          <>
            {clean ? null : <SubmitBlockNote id="stat-import-why" blocker={checkBlocker} className="mr-auto" />}
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            {clean ? (
              <Button variant="strong" onClick={() => run(true)} disabled={busy}>
                {busy ? 'Publishing' : `Publish ${fyBounds(fy).label}`}
              </Button>
            ) : (
              <Button
                variant="strong"
                onClick={() => run(false)}
                disabled={Boolean(checkBlocker) || busy}
                aria-describedby={checkBlocker ? 'stat-import-why' : undefined}
              >
                {busy ? 'Checking' : 'Check file'}
              </Button>
            )}
          </>
        }
      >
        <div className="grid gap-4 text-[13.5px] text-ink-2">
          <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <div className="grid gap-1.5">
              <Label htmlFor="stat-import-fy">Financial year</Label>
              <FilterSelect
                id="stat-import-fy"
                size="md"
                className="w-full [&>select]:w-full"
                value={fy}
                disabled={busy}
                onChange={(event) => {
                  setFy(event.target.value);
                  setResult(null);
                }}
                options={importableYears.map((key) => ({ value: key, label: fyBounds(key).label }))}
              />
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="stat-import-file">Excel file (.xlsx)</Label>
              <input
                key={inputKey}
                id="stat-import-file"
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={busy}
                className="min-w-0 text-[13px] text-ink-2 file:mr-2.5 file:h-control-sm file:rounded-md file:border-1.5 file:border-line-strong file:bg-surface-raised file:px-2.5 file:text-[13px] file:font-medium file:text-ink"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setResult(null);
                  setFailure(null);
                }}
              />
            </div>
          </div>

          <p className="text-[12.5px] text-ink-muted">
            Fill in the{' '}
            <a className="font-medium text-brand-text hover:underline" href={TEMPLATE_URL} download>
              blank template
            </a>
            {sourceYear ? (
              <>
                , or start from{' '}
                <a
                  className="font-medium text-brand-text hover:underline"
                  href={`${TEMPLATE_URL}?fy=${encodeURIComponent(sourceYear)}`}
                  download
                >
                  the {fyBounds(sourceYear).label} calendar
                </a>{' '}
                and change its dates
              </>
            ) : null}
            . Publishing replaces the whole calendar for the year you pick.
          </p>

          {failure ? (
            <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
              {failure}
            </p>
          ) : null}

          {result && result.fy.key === fy ? <ImportResult result={result} /> : null}
        </div>
      </Modal>
    </>
  );
}

function ImportResult({ result }: { result: StatutoryCalendarImportResponse }) {
  const { summary, errors, warnings, replaces, fy } = result;
  // Row 0 is the file itself, such as a client's own calendar uploaded here by mistake.
  const fileWarnings = warnings.filter((w) => w.row === 0);
  const rowWarnings = warnings.filter((w) => w.row !== 0);
  if (errors.length) {
    return (
      <section className="grid gap-2" aria-live="polite">
        <p className="font-semibold text-danger">
          {plural(errors.length, 'problem')} to fix in {result.fileName}. Nothing was saved.
        </p>
        <div className="max-h-72 overflow-auto rounded-md border border-line">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="sticky top-0 bg-surface-sunken text-[12px] font-semibold text-ink-2">
              <tr>
                <th className="px-3 py-2">Row</th>
                <th className="px-3 py-2">Column</th>
                <th className="px-3 py-2">Problem</th>
              </tr>
            </thead>
            <tbody>
              {errors.slice(0, ERRORS_SHOWN).map((e, i) => (
                <tr key={`${e.row}-${e.column ?? ''}-${i}`} className="border-t border-line-soft align-top">
                  <td className="px-3 py-1.5 tabular-nums">{e.row || '-'}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">{e.column ?? '-'}</td>
                  <td className="px-3 py-1.5">{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {errors.length > ERRORS_SHOWN ? (
          <p className="text-[12.5px] text-ink-muted">The first {ERRORS_SHOWN} are shown. Fix these and check the file again.</p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="grid gap-3" aria-live="polite">
      <p>
        <span className="font-semibold text-ink">{plural(summary.total, 'deadline')}</span> for {fy.label} in{' '}
        {result.fileName}. The file is ready to publish.
      </p>
      {replaces ? (
        <p className="flex items-center gap-1.5">
          Publishing replaces the current calendar.
          <WarnNote
            message={`${fy.label} already has a calendar of ${plural(replaces.rowCount, 'deadline')}${
              replaces.source === 'built-in'
                ? ' built into the app'
                : replaces.importedAt
                  ? `, imported on ${dateLabel(replaces.importedAt)}${replaces.importedByName ? ` by ${replaces.importedByName}` : ''}`
                  : ''
            }.`}
          />
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <CountList title="By month" rows={summary.months.map((m) => ({ label: monthLabel(m.month), count: m.count }))} />
        <CountList title="By act" rows={summary.acts} />
      </div>
      {fileWarnings.map((w, i) => (
        <p key={`file-${i}`} role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-[13px] font-medium text-ink">
          {w.message}
        </p>
      ))}
      {rowWarnings.length ? (
        <div className="grid gap-1 text-[12.5px] text-ink-muted">
          {rowWarnings.slice(0, 10).map((w, i) => (
            <p key={`${w.row}-${i}`}>
              Row {w.row}: {w.message}
            </p>
          ))}
          {rowWarnings.length > 10 ? <p>And {plural(rowWarnings.length - 10, 'more repeated row')}.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function CountList({ title, rows }: { title: string; rows: readonly { label: string; count: number }[] }) {
  return (
    <div className="rounded-md border border-line">
      <p className="border-b border-line-soft bg-surface-sunken px-3 py-1.5 text-[12px] font-semibold text-ink-2">{title}</p>
      <ul className="max-h-56 overflow-auto">
        {rows.map((row) => (
          <li key={row.label} className="flex justify-between gap-3 border-b border-line-soft px-3 py-1.5 last:border-b-0">
            <span>{row.label}</span>
            <span className="tabular-nums text-ink">{row.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
