'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, ArrowUpRight, FileSpreadsheet, History, MapPin, Scale, TriangleAlert } from 'lucide-react';

import { stateByCode, statesForPicker } from '@/data/labour-registers/states';
import { labourBatchRefusal } from '@/lib/labour-registers/stage-gate';
import {
  formsByAct,
  formsFor,
  monthPeriod,
  needsAttendanceGrid,
  regimeSummary,
  retentionYears,
} from '@/lib/labour-registers/catalogue';
import { IndiaMap, IndiaMapLegend, type MapState } from '@/components/labour-registers/IndiaMap';
import { LabourRegistersTheme } from '@/components/labour-registers/LabourRegistersTheme';
import { LrBanner, LrCard, LrCardHead, LrChip } from '@/components/labour-registers/primitives';
import { WarnNote } from '@/components/ui/warn-note';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { actSource } from '@/data/labour-registers/sources';
import { lr, statusTone } from '@/components/labour-registers/theme';

/**
 * LABOUR REGISTERS — the state and period picker, and the catalogue of what is due.
 *
 * The jurisdiction is picked on a map of India, with a list of the same states beside it. Both
 * read the same rows, so they cannot disagree, and the list is the keyboard and screen-reader
 * path: the small jurisdictions (Delhi, Chandigarh, Goa, Sikkim, Puducherry, the islands) are
 * a few pixels across at page scale and are high-volume compliance states, so the map alone
 * would make the most-used targets the hardest to hit. What the geometry does and does not
 * depict, and its licence, are documented in `src/data/labour-registers/india-outline.ts`.
 *
 * The screen is styled with the feature's own tokens rather than Spectrum's — see
 * `src/components/labour-registers/theme.ts` for why that fork exists and what deleting it
 * would take.
 *
 * A client component, and it has to be one. It reads the catalogue, which is pure data, so
 * there is nothing to fetch and no spinner to show — but it hands Lucide icons to client
 * components, and a function cannot cross the server-to-client boundary, so rendering this as a
 * server component throws at request time. A unit test does not catch it (jsdom renders
 * everything as plain React, with no boundary); `npm run e2e:smoke` does.
 */

/** `?state=` and `?period=` carry the choice across a refresh. */
export interface LabourRegistersPageProps {
  shellBase: string;
  stateCode?: string;
  /** `YYYY-MM`. */
  period?: string;
  /** False on the client portal, where the page is download-only. */
  canPrepare?: boolean;
  /**
   * The clients this preparer can open a batch for. Opening one needs a client as well as a
   * state, and this screen is state-first, so the client is chosen here.
   */
  engagements?: Array<{
    id: string;
    name: string;
    /** `isIncorporated`; Open is disabled with the reason when false (no registers before the COI). */
    incorporated?: boolean;
    incorporationDate?: string | null;
  }>;
  /**
   * Opened from one client's record (`?client=`): that client is preselected and the picker is
   * not shown. Ignored unless the id is one of `engagements`, which the server already scoped.
   */
  lockedClientId?: string;
  /**
   * Batches already opened, newest period first.
   *
   * Without this there was no way back to last month at all: a batch could only be reached by
   * pressing Open for exactly its client, state and period again.
   */
  recent?: Array<{ id: string; stateCode: string; periodFrom: string; status: string; client: string }>;
  /**
   * The states this client actually has an establishment in. When given, the map shows those at
   * full strength and fades the rest, so a client with one establishment is not asked to find
   * it among thirty-six. Left out, every configured state reads as reachable.
   */
  relevantStates?: string[];
  /**
   * Where the state links point. Defaults to the shell's own `…/labour-registers` route; the
   * Payroll page passes its own URL (with `tab=labour-registers`) so a state pick stays inside
   * the payroll tab instead of leaving it.
   */
  linkBase?: string;
  /** True inside the Payroll page, which already has its own header, so the hero is left out. */
  embedded?: boolean;
}

function parsePeriod(period: string | undefined): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})$/.exec(period ?? '');
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  /* Registers are prepared for the month that has just closed. */
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return { year: prev.getUTCFullYear(), month: prev.getUTCMonth() + 1 };
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** The six status words, and nothing else (Spectrum rule 5, which the fork keeps). */
function formStatus(hasPeriodClosed: boolean): string {
  return hasPeriodClosed ? 'Not started' : 'Upcoming';
}

export function LabourRegistersPage({
  shellBase,
  stateCode,
  period,
  canPrepare = true,
  relevantStates,
  engagements = [],
  lockedClientId,
  recent = [],
  linkBase,
  embedded = false,
}: LabourRegistersPageProps) {
  const router = useRouter();
  const lockedClient = lockedClientId ? engagements.find((e) => e.id === lockedClientId) : undefined;
  const [engagementId, setEngagementId] = useState(lockedClient?.id ?? engagements[0]?.id ?? '');
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState('');
  const states = statesForPicker();
  const selected = stateByCode(stateCode ?? '') ?? states.find((s) => s.configured)!;
  const { year, month } = parsePeriod(period);
  const periodRange = monthPeriod(year, month);
  const periodLabel = `${MONTH_NAMES[month - 1]} ${year}`;
  // The same rule the repository refuses with, so the button never offers what the server refuses.
  const chosen = engagements.find((e) => e.id === engagementId);
  const openBlocked =
    chosen && chosen.incorporated !== undefined
      ? labourBatchRefusal({ incorporated: chosen.incorporated, incorporationDate: chosen.incorporationDate }, periodRange.from)?.message ?? ''
      : '';

  const forms = selected.configured ? formsFor(selected.code, periodRange) : [];
  const byAct = formsByAct(forms);
  const summary = regimeSummary(selected, periodRange);
  const shownRecent = lockedClient ? recent.filter((b) => b.client === lockedClient.name) : recent;
  const closed = periodRange.to < new Date().toISOString().slice(0, 10);
  const status = formStatus(closed);

  const base = linkBase ?? `${shellBase}/labour-registers${lockedClient ? `?client=${encodeURIComponent(lockedClient.id)}` : ''}`;
  const href = (code: string) =>
    `${base}${base.includes('?') ? '&' : '?'}state=${code}&period=${year}-${String(month).padStart(2, '0')}`;

  const configured = states.filter((s) => s.configured);
  /* The figures are counted from the same catalogue the list below reads, so nothing on this
     page can claim a number the rows do not support. */
  const catalogueTotal = configured.reduce((n, s) => n + formsFor(s.code, periodRange).length, 0);

  const relevant = relevantStates ? new Set(relevantStates) : null;
  const tiles: MapState[] = states.map((state) => ({
    code: state.code,
    configured: state.configured,
    relevant: relevant ? relevant.has(state.code) : true,
    count: state.configured ? formsFor(state.code, periodRange).length : undefined,
    status,
  }));

  /**
   * Open the batch for this client, state and period.
   *
   * It has to be a request rather than a link, because the batch may not exist yet: the route
   * finds or creates it and hands back an id, which is what `?batch=` needs. Before this
   * existed the button was a link back to this same page, which is why pressing it appeared to
   * do nothing at all.
   */
  async function open() {
    if (!engagementId || opening || openBlocked) return;
    setOpening(true);
    setOpenError('');
    try {
      const res = await fetch('/api/labour-registers/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          engagementId,
          stateCode: selected.code,
          periodFrom: periodRange.from,
          periodTo: periodRange.to,
        }),
      });
      if (!res.ok) {
        const refused = res.status === 409 || res.status === 422 ? ((await res.json().catch(() => null)) as { message?: string } | null)?.message : undefined;
        setOpenError(refused ?? (res.status === 404 ? 'That client is not yours to open.' : 'Could not open the batch.'));
        return;
      }
      const { batchId } = (await res.json()) as { batchId: string };
      router.push(`${shellBase}/labour-registers?batch=${batchId}`);
    } catch {
      setOpenError('Could not reach the server.');
    } finally {
      setOpening(false);
    }
  }

  const retention = retentionYears(forms);
  /* One low strip in place of the hero and four stat boxes. Every figure is counted above. */
  const strip = [
    `${configured.length} states`,
    `${catalogueTotal} forms`,
    `${forms.length} due in ${selected.name}`,
    retention ? `${retention} yr retention` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <LabourRegistersTheme className="flex flex-col gap-3">
      {embedded ? null : (
        <LrCard className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <h1 className="sr-only">Labour registers</h1>
          <span className="text-[13px] font-semibold text-[var(--lr-ink)]">{strip}</span>
          {summary.hybrid && selected.configured ? <WarnNote message="Old and new rules both apply this month" /> : null}
          <div className="flex-grow" />
          {canPrepare ? (
            <Link href={`${shellBase}/labour-registers?codes=1`} className={lr.quiet}>
              <Scale className="size-4" strokeWidth={1.8} aria-hidden={true} />
              Rules and checks
            </Link>
          ) : null}
        </LrCard>
      )}

      <div className="flex flex-wrap gap-3">
        {/* The jurisdiction panel: the map, and the same states as a list. */}
        <LrCard className="min-w-0 flex-[999_1_520px]">
          <LrCardHead
            icon={MapPin}
            tone="reg"
            label="Jurisdiction"
            right={<LrChip tone="neutral">{configured.length} configured</LrChip>}
          />

          <div className="flex flex-wrap items-start gap-4 px-4 pb-4 pt-3.5">
            <div className="min-w-[280px] flex-[0_0_352px]">
              <IndiaMap states={tiles} selected={selected.code} href={href} focusRelevant={Boolean(relevant)} />
              <IndiaMapLegend className="mt-2.5" />
            </div>

            <div className="flex min-w-0 flex-[999_1_220px] flex-col gap-2">
              <div className={lr.headLabel}>Or choose from the list</div>

              <ul className="m-0 list-none overflow-hidden rounded-[var(--lr-radius-card)] border border-[var(--lr-line)] p-0">
                {configured.map((state) => {
                  const isSelected = state.code === selected.code;
                  const count = formsFor(state.code, periodRange).length;
                  return (
                    <li key={state.code} className="border-t border-[var(--lr-raised)] first:border-t-0">
                      <Link
                        href={href(state.code)}
                        aria-current={isSelected ? 'page' : undefined}
                        className={`flex items-center gap-2.5 px-3 py-2.5 ${isSelected ? 'bg-[var(--lr-primary-soft)]' : ''}`}
                      >
                        <span
                          aria-hidden="true"
                          className="size-2 flex-none rounded-[3px]"
                          style={{ background: isSelected ? 'var(--lr-primary)' : 'var(--lr-reg)' }}
                        />
                        <span className="min-w-0 flex-grow text-[13px] font-semibold text-[var(--lr-ink)]">
                          {state.name}
                        </span>
                        {isSelected ? (
                          <LrChip className="bg-[var(--lr-surface)] text-[var(--lr-primary-deep)]">Selected</LrChip>
                        ) : (
                          <span className="text-[12px] tabular-nums text-[var(--lr-muted)]">{count} forms</span>
                        )}
                      </Link>
                    </li>
                  );
                })}
                {states.length > configured.length ? (
                  <li className="flex items-center gap-2.5 border-t border-[var(--lr-raised)] bg-[var(--lr-canvas)] px-3 py-2.5">
                    <span aria-hidden="true" className="size-2 flex-none rounded-[3px] bg-[var(--lr-faint)]" />
                    <span className="min-w-0 flex-grow text-[13px] font-semibold text-[var(--lr-muted)]">
                      {states.length - configured.length} other states and union territories
                    </span>
                    <span className="text-[12px] text-[var(--lr-faint)]">Not configured</span>
                  </li>
                ) : null}
              </ul>

              {selected.configured && canPrepare ? (
                <div className="mt-1 flex flex-col gap-2">
                  {lockedClient ? (
                    <p className="m-0 text-[14px] font-semibold text-[var(--lr-ink)]">{lockedClient.name}</p>
                  ) : (
                    <>
                  <label htmlFor="lr-client" className={lr.headLabel}>
                    For which client
                  </label>
                  <select
                    id="lr-client"
                    value={engagementId}
                    onChange={(e) => setEngagementId(e.target.value)}
                    className={`${lr.select} w-full`}
                  >
                    {engagements.length === 0 ? <option value="">No clients you can prepare for</option> : null}
                    {engagements.map((eng) => (
                      <option key={eng.id} value={eng.id}>
                        {eng.name}
                      </option>
                    ))}
                  </select>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={open}
                    disabled={!engagementId || opening || Boolean(openBlocked)}
                    aria-describedby={openBlocked ? 'lr-open-blocked' : undefined}
                    className={lr.primary}
                  >
                    {opening ? 'Opening…' : `Open ${selected.name} · ${periodLabel}`}
                    <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
                  </button>
                  {openBlocked ? (
                    <p id="lr-open-blocked" className="m-0 text-[13px] text-[var(--lr-muted)]">
                      {openBlocked}
                    </p>
                  ) : null}
                  {openError ? (
                    <p className="m-0 text-[13px] text-[var(--lr-bad)]" role="alert">
                      {openError}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </LrCard>

        {/* The side rail. */}
        <aside className="flex min-w-[260px] flex-[0_1_318px] flex-col gap-3">
          {shownRecent.length > 0 ? (
            <LrCard>
              <LrCardHead icon={History} tone="neutral" label="Recently opened" />
              <ul className="m-0 list-none p-0">
                {shownRecent.slice(0, 6).map((batch, i) => (
                  <li key={batch.id} className={i > 0 ? 'border-t border-[var(--lr-raised)]' : undefined}>
                    <Link
                      href={`${shellBase}/labour-registers?batch=${batch.id}`}
                      className="flex items-center gap-2.5 px-4 py-2.5"
                    >
                      <span className="min-w-0 flex-grow">
                        <span className="block truncate text-[13px] font-semibold text-[var(--lr-ink)]">
                          {batch.client}
                        </span>
                        <span className={`${lr.small} block`}>
                          {stateByCode(batch.stateCode)?.name ?? batch.stateCode} ·{' '}
                          {MONTH_NAMES[Number(batch.periodFrom.slice(5, 7)) - 1]} {batch.periodFrom.slice(0, 4)}
                        </span>
                      </span>
                      <LrChip>{batch.status === 'open' ? 'In progress' : batch.status === 'generated' ? 'Done' : 'Waiting'}</LrChip>
                    </Link>
                  </li>
                ))}
              </ul>
            </LrCard>
          ) : null}

          {/* One line of status for the period (owner taste pass), in place of the side cards. */}
          <p className={`${lr.small} m-0 px-1`}>
            {summary.stateForms} state forms · {summary.centralForms} central forms · {byAct.length} acts
            {selected.configured && needsAttendanceGrid(forms) ? ' · needs a paysheet and an attendance sheet' : ''}
          </p>

          {canPrepare ? null : (
            <LrBanner icon={TriangleAlert} tone="info">
              Downloads only. Column mapping, generation and sign-off stay with the SBC team.
            </LrBanner>
          )}
        </aside>
      </div>

      {/* The catalogue itself, act by act. */}
      {!selected.configured ? (
        <LrCard className="px-5 py-8 text-center">
          <p className={`${lr.body} m-0`}>
            {selected.name} has no form catalogue yet. Pick a configured state, or ask for this one to be added.
          </p>
        </LrCard>
      ) : (
        byAct.map(({ act, forms: actForms }) => {
          const source = actSource(act);
          return (
          <LrCard key={act}>
            <LrCardHead
              icon={FileSpreadsheet}
              tone="blue"
              label={act}
              right={<LrChip tone="neutral">{`${actForms.length} form${actForms.length === 1 ? '' : 's'}`}</LrChip>}
            />
            <ul className="m-0 list-none p-0">
              {actForms.map((form, i) => (
                <li
                  key={form.id}
                  className={`flex flex-wrap items-center gap-3 px-4 py-2.5 ${i > 0 ? 'border-t border-[var(--lr-raised)]' : ''}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[var(--lr-ink)]">
                      Form {form.formNumber} — {form.title}
                    </div>
                    {/* Rule and period are prose, so they read in the body face, not in code mono. */}
                    <div className="mt-0.5 text-[12.5px] text-[var(--lr-muted)]">
                      {form.rule} · {form.period} · {form.columns.length} columns
                      {form.verification.status === 'unverified'
                        ? ' · not yet checked against the prescribed form'
                        : ''}
                    </div>
                  </div>
                  {source ? (
                    <Tooltip delayDuration={150}>
                      <TooltipTrigger asChild>
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Official source: ${source.site} (opens in a new tab)`}
                          className="inline-flex size-6 items-center justify-center rounded text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40"
                        >
                          <ArrowUpRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
                        </a>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="px-2 py-1 text-xs">
                        Official source: {source.site}
                      </TooltipContent>
                    </Tooltip>
                  ) : null}
                  <LrChip tone={statusTone(status)}>{status}</LrChip>
                </li>
              ))}
            </ul>
          </LrCard>
          );
        })
      )}
    </LabourRegistersTheme>
  );
}
