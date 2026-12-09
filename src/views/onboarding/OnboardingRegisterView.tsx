'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, FileSpreadsheet, FolderOpen, Search } from 'lucide-react';

import { DashSection } from '@/components/dash/DashSection';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { buttonVariants } from '@/components/ui/button-variants';
import { Button } from '@/components/ui/button';
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { FilterSelect } from '@/components/ui/native-select';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { UploadTile } from '@/components/ui/upload-tile';
import { useApp } from '@/context/AppContext';
import { downloadCsv } from '@/lib/compliance/spectrum-status';
import { connectionsPath } from '@/lib/connections/paths';
import { BULK_COLUMN_LABEL, TEMPLATE_COLUMNS, type BulkCreateOutcome, type BulkRowPlan, type BulkRowStatus } from '@/lib/onboarding/bulk/types';
import { onboardingCsvTemplate } from '@/lib/onboarding/bulk/csv';
import { registerCells, type RegisterCell, type RegisterRow } from '@/lib/onboarding/bulk/register';
import { errorMessage } from '@/lib/toast-errors';
import { showDay } from '@/views/onboarding/format';
import { useBulkCreate, useOnboardingRegister, type BulkRun } from '@/views/onboarding/use-onboarding-register';

/**
 * THE ONBOARDING REGISTER (client onboarding M5), one page for the super admin, admins and
 * managers. It lists every SharePoint client folder next to its project, with where the project's
 * onboarding stands, and links each project to its onboarding page. SharePoint is read as the
 * signed-in person; without a Microsoft 365 connection the page lists the projects only.
 *
 * Firm admins also create projects in bulk from a CSV: the file is checked first, then the ready
 * rows are created a few at a time. No client is emailed or messaged.
 */

const HEAD = 'h-9 border-b-1.5 border-line px-3 text-left text-[11.5px] font-medium uppercase tracking-[.07em] text-ink-muted whitespace-nowrap';
const CELL = 'px-3 py-2.5 align-top';

/** Rows drawn at first; the rest follow on "Show all", so a 1,000-folder register stays quick. */
const FIRST_ROWS = 200;

type Filter = 'all' | 'project' | 'none' | 'progress' | 'live' | 'not-started';

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: 'All folders and projects' },
  { value: 'project', label: 'With a project' },
  { value: 'none', label: 'No project yet' },
  { value: 'not-started', label: 'Onboarding not started' },
  { value: 'progress', label: 'Onboarding in progress' },
  { value: 'live', label: 'Live' },
];

function keep(row: RegisterRow, filter: Filter, query: string): boolean {
  const p = row.project;
  if (filter === 'project' && !p) return false;
  if (filter === 'none' && p) return false;
  if (filter === 'live' && p?.onboarding?.status !== 'live') return false;
  if (filter === 'progress' && p?.onboarding?.status !== 'in_progress') return false;
  if (filter === 'not-started' && (!p || p.onboarding)) return false;
  if (!query) return true;
  return `${row.folder?.name ?? ''} ${p?.companyName ?? ''}`.toLowerCase().includes(query);
}

function CellChip({ cell }: { cell: RegisterCell }) {
  if (cell.text === '—') return <span className="text-ink-muted">—</span>;
  return (
    <Chip tone={cell.tone as ChipTone} raw className="max-w-[180px]">
      {cell.text}
    </Chip>
  );
}

/** The project's onboarding page for this person's shell. The super admin uses the admin pages. */
function onboardingHref(role: string | undefined, project: { id: string; slug: string | null }): string {
  const base = role === 'manager' ? '/app/manager' : '/app/admin';
  return `${base}/projects/${encodeURIComponent(project.slug ?? project.id)}/onboarding`;
}

function RegisterTable({ rows, role }: { rows: RegisterRow[]; role: string | undefined }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[1080px] border-collapse text-[13.5px]">
        <thead>
          <tr>
            <th scope="col" className={HEAD}>Client folder</th>
            <th scope="col" className={HEAD}>Project</th>
            <th scope="col" className={HEAD}>Start phase</th>
            <th scope="col" className={HEAD}>Track from</th>
            <th scope="col" className={HEAD}>Team</th>
            <th scope="col" className={HEAD}>Tracker</th>
            <th scope="col" className={HEAD}>Import</th>
            <th scope="col" className={HEAD}>Evidence</th>
            <th scope="col" className={HEAD}>Live</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const cells = registerCells(row);
            const p = row.project;
            return (
              <tr key={row.key} className="border-b border-line-soft last:border-b-0 hover:bg-surface-sunken/60">
                <td className={`${CELL} max-w-[260px]`}>
                  {row.folder ? (
                    <span className="flex items-start gap-1.5">
                      <FolderOpen size={14} strokeWidth={1.6} className="mt-[3px] flex-none text-ink-muted" aria-hidden />
                      <span className="min-w-0 break-words text-ink">{row.folder.name || 'Linked folder'}</span>
                    </span>
                  ) : (
                    <span className="text-ink-muted">No folder</span>
                  )}
                  {row.match === 'name' ? <span className="block pt-0.5 text-[12px] text-ink-muted">Matched by name, not linked yet</span> : null}
                </td>
                <td className={`${CELL} max-w-[240px]`}>
                  {p ? (
                    <Link href={onboardingHref(role, p)} className="font-medium text-ink underline-offset-2 hover:underline">
                      {p.companyName}
                    </Link>
                  ) : (
                    <span className="text-ink-muted">No project</span>
                  )}
                </td>
                <td className={CELL}>
                  <CellChip cell={cells.phase} />
                </td>
                <td className={`${CELL} whitespace-nowrap tabular-nums text-ink-2`}>{cells.trackFrom ? showDay(cells.trackFrom) : '—'}</td>
                <td className={`${CELL} max-w-[200px] text-ink-2`}>
                  {p ? (
                    <>
                      <span className="block truncate" title={p.managers.join(', ')}>
                        {p.managers.join(', ') || '—'}
                      </span>
                      <span className="block truncate text-[12px] text-ink-muted" title={p.leads.join(', ')}>
                        {p.leads.join(', ')}
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={CELL}>
                  <CellChip cell={cells.tracker} />
                </td>
                <td className={CELL}>
                  <CellChip cell={cells.importStatus} />
                </td>
                <td className={CELL}>
                  <CellChip cell={cells.evidence} />
                </td>
                <td className={CELL}>
                  <CellChip cell={cells.live} />
                  {p?.onboarding?.liveAt ? <span className="block pt-0.5 text-[12px] text-ink-muted">{showDay(p.onboarding.liveAt)}</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const STATUS_CHIP: Record<BulkRowStatus, { word: string; tone: ChipTone }> = {
  ready: { word: 'Ready', tone: 'ok' },
  draft: { word: 'Draft', tone: 'idle' },
  exists: { word: 'In the app', tone: 'prog' },
  error: { word: 'Fix first', tone: 'bad' },
};

function outcomeLine(outcome: BulkCreateOutcome | undefined): { text: string; tone: ChipTone } | null {
  if (!outcome) return null;
  if (outcome.status === 'created') return { text: outcome.note ?? (outcome.folderLinked ? 'Created and linked to its folder.' : 'Created.'), tone: 'ok' };
  if (outcome.status === 'skipped') return { text: `Skipped: ${outcome.reason}`, tone: 'idle' };
  return { text: `Failed: ${outcome.error}`, tone: 'bad' };
}

function PreviewTable({ rows, results, role }: { rows: BulkRowPlan[]; results: Map<number, BulkCreateOutcome>; role: string | undefined }) {
  return (
    <div className="relative max-h-[520px] overflow-auto">
      <table className="w-full min-w-[860px] border-collapse text-[13.5px]">
        <thead className="sticky top-0 bg-surface-raised">
          <tr>
            <th scope="col" className={HEAD}>Row</th>
            <th scope="col" className={HEAD}>Folder</th>
            <th scope="col" className={HEAD}>Company</th>
            <th scope="col" className={HEAD}>Check</th>
            <th scope="col" className={HEAD}>Notes</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const chip = STATUS_CHIP[r.status];
            const result = results.get(r.rowNumber);
            const line = outcomeLine(result);
            return (
              <tr key={r.rowNumber} className="border-b border-line-soft last:border-b-0">
                <td className={`${CELL} tabular-nums text-ink-muted`}>{r.rowNumber}</td>
                <td className={`${CELL} max-w-[220px] break-words text-ink-2`}>{r.folderText || '—'}</td>
                <td className={`${CELL} max-w-[220px] break-words text-ink`}>
                  {result?.status === 'created' ? (
                    <Link href={onboardingHref(role, { id: result.engagementId, slug: result.slug })} className="font-medium underline-offset-2 hover:underline">
                      {result.companyName}
                    </Link>
                  ) : (
                    r.companyText || '—'
                  )}
                </td>
                <td className={CELL}>
                  <Chip tone={chip.tone} raw>
                    {chip.word}
                  </Chip>
                </td>
                <td className={`${CELL} text-[12.5px]`}>
                  {line ? <span className={line.tone === 'bad' ? 'block text-danger' : 'block text-ink'}>{line.text}</span> : null}
                  {r.reasons.map((reason) => (
                    <span key={reason} className={r.status === 'error' ? 'block text-danger' : 'block text-ink-2'}>
                      {reason}
                    </span>
                  ))}
                  {r.warnings.map((warning) => (
                    <span key={warning} className="block text-ink-muted">
                      {warning}
                    </span>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function runSummary(run: BulkRun): string | null {
  if (run.total === 0) return null;
  const created = run.results.filter((r) => r.status === 'created').length;
  const skipped = run.results.filter((r) => r.status === 'skipped').length;
  const failed = run.results.filter((r) => r.status === 'failed').length;
  const head = run.running ? `Creating… ${run.done} of ${run.total} rows sent.` : run.stopped ? `Stopped after ${run.done} of ${run.total} rows.` : `Done: ${run.done} of ${run.total} rows sent.`;
  return `${head} ${created} created, ${skipped} skipped, ${failed} failed.`;
}

function BulkCreate({ role }: { role: string | undefined }) {
  const { file, pickFile, clearFile, recheck, preview, previewing, previewError, run, createReady, stop } = useBulkCreate();
  const results = useMemo(() => new Map(run.results.map((r) => [r.rowNumber, r])), [run.results]);
  const ready = preview?.counts.ready ?? 0;
  const summary = runSummary(run);

  return (
    <DashSection
      title="Create projects from a CSV"
      meta="admins"
      right={
        <Button size="sm" variant="outline" onClick={() => downloadCsv('onboarding-template.csv', onboardingCsvTemplate())}>
          <Download aria-hidden />
          Template
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="max-w-[760px] text-[13.5px] text-ink-2">
          One row per client: {TEMPLATE_COLUMNS.map((c) => BULK_COLUMN_LABEL[c]).join(', ')}. Columns are matched by their names. A
          row with no client email stays a draft. A subsidiary may add Parent company and Registered address. The file is checked
          first; nothing is created until you press Create. No client gets an email or a WhatsApp message, and new client logins
          get a password nobody is told.
        </p>

        <UploadTile
          label="Onboarding CSV"
          hint="Drop a .csv file here, or click to choose one. Save it from Excel as CSV UTF-8."
          icon={FileSpreadsheet}
          accept=".csv,text/csv"
          fileName={file?.name ?? null}
          busy={previewing}
          disabled={run.running}
          detail={preview ? `${preview.rows.length} rows read` : undefined}
          onPick={(f) => void pickFile(f)}
          className="max-w-[420px]"
        />

        {previewError ? (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
            {errorMessage(previewError)}
          </p>
        ) : null}

        {preview ? (
          <div className="space-y-3">
            {preview.missing.length > 0 ? (
              <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
                The file has no {preview.missing.map((c) => BULK_COLUMN_LABEL[c]).join(', ')} column. Add {preview.missing.length === 1 ? 'it' : 'them'} and choose the
                file again.
              </p>
            ) : null}
            {preview.headerMode === 'positions' ? (
              <p className="text-[13px] text-ink-2">The first line names no column, so the columns were read in the template order.</p>
            ) : null}
            {preview.ignored.length > 0 ? <p className="text-[13px] text-ink-muted">Columns not used: {preview.ignored.join(', ')}.</p> : null}
            {preview.sharepointNote ? <p className="text-[13px] text-ink-2">Folders were not checked. {preview.sharepointNote}</p> : null}

            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              {(Object.keys(STATUS_CHIP) as BulkRowStatus[]).map((status) => (
                <Chip key={status} tone={STATUS_CHIP[status].tone} raw>
                  {`${preview.counts[status]} ${STATUS_CHIP[status].word.toLowerCase()}`}
                </Chip>
              ))}
              <span className="flex-1" />
              {run.running ? (
                <Button size="sm" variant="outline" onClick={stop}>
                  Stop
                </Button>
              ) : (
                <>
                  <Button size="sm" variant="outline" onClick={clearFile}>
                    Clear
                  </Button>
                  <Button size="sm" variant="outline" onClick={recheck}>
                    Check again
                  </Button>
                  <Button size="sm" disabled={ready === 0 || run.total > 0} onClick={() => void createReady()}>
                    {ready === 0 ? 'Nothing ready to create' : `Create ${ready} project${ready === 1 ? '' : 's'}`}
                  </Button>
                </>
              )}
            </div>

            {summary ? (
              <p role="status" className="text-[13px] text-ink">
                {summary}
              </p>
            ) : null}
            {run.error ? (
              <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
                {run.error} Check the file again, then create the rest; rows already created are skipped.
              </p>
            ) : null}
            {!run.running && run.total > 0 ? (
              <p className="text-[13px] text-ink-muted">To create more rows from this file, press Check again; rows already created show as in the app.</p>
            ) : null}

            {preview.rows.length > 0 ? <PreviewTable rows={preview.rows} results={results} role={role} /> : null}
          </div>
        ) : null}
      </div>
    </DashSection>
  );
}

export default function OnboardingRegisterView({ path }: { path: string }) {
  const { user } = useApp();
  const { register, registerLoading, registerError } = useOnboardingRegister();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (register?.rows ?? []).filter((r) => keep(r, filter, q));
  }, [register, filter, query]);
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);
  const counts = register?.counts;
  const sharepoint = register?.sharepoint;
  const canConnect = sharepoint?.state === 'off' && (sharepoint.code === 'not_connected' || sharepoint.code === 'reconnect');

  return (
    <PageTransition>
      <SEO title="Onboarding — VCFO Suite" description="Every SharePoint client folder and where its onboarding stands." path={path} />

      <header className="mb-4">
        <h1 className="text-[28px] font-medium leading-9 tracking-[-0.01em] text-ink">Onboarding</h1>
        <p className="pt-1 text-[13.5px] text-ink-muted">
          {counts
            ? `${sharepoint?.state === 'ok' ? `${counts.folders} client folders · ` : ''}${counts.withProject} projects · ${counts.live} live · ${counts.inProgress} in progress · ${counts.notStarted} not started`
            : 'Every SharePoint client folder and where its onboarding stands.'}
        </p>
      </header>

      <div className="space-y-4">
        {sharepoint?.state === 'off' ? (
          <div className="flex flex-wrap items-center gap-3 rounded-md border-1.5 border-line bg-surface-raised px-4 py-3" role="note">
            <span className="min-w-0 flex-1 text-[13.5px] text-ink">
              {canConnect
                ? 'Connect Microsoft 365 to see every SharePoint client folder here. Until then the register lists the projects only.'
                : `The SharePoint client folders are not shown. ${sharepoint.message}`}
            </span>
            {canConnect ? (
              <a href={connectionsPath(user?.role ?? 'admin')} className={buttonVariants({ size: 'sm' })}>
                Connect Microsoft 365
              </a>
            ) : null}
          </div>
        ) : null}

        {register?.canCreate ? <BulkCreate role={user?.role} /> : null}

        <DashSection
          title="Register"
          meta={register ? `${rows.length} of ${register.rows.length}` : undefined}
          flush
          right={
            <span className="flex flex-wrap items-center gap-2">
              <span className="relative inline-flex">
                <Search size={14} strokeWidth={1.6} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden />
                <Input
                  aria-label="Search folders and projects"
                  placeholder="Search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="h-control-sm w-[200px] pl-8 text-[13px]"
                />
              </span>
              <FilterSelect aria-label="Show" options={FILTERS} value={filter} onChange={(e) => setFilter(e.target.value as Filter)} />
            </span>
          }
        >
          {registerLoading ? (
            <SkeletonRows rows={8} className="m-4" />
          ) : registerError ? (
            <p role="alert" className="m-4 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
              {errorMessage(registerError)}
            </p>
          ) : rows.length === 0 ? (
            <EmptyState title={register?.rows.length ? 'Nothing matches the search.' : 'No client folders or projects yet.'} className="m-4" />
          ) : (
            <>
              <RegisterTable rows={shown} role={user?.role} />
              {rows.length > shown.length ? (
                <div className="border-t border-line-soft px-4 py-3">
                  <Button size="sm" variant="outline" onClick={() => setShowAll(true)}>
                    Show all {rows.length}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </DashSection>
      </div>
    </PageTransition>
  );
}
