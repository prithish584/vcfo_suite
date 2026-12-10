'use client';

import { useMisViews } from '@/hooks/use-mis-views';
import { exact, hours, monthLabel, monthLong, pct } from '@/lib/mis/format';
import { lateEntriesNote, lateEntriesTitle, reportStatusLabel } from '@/lib/mis/close';
import type { MisLateEntries, MisSnapshot } from '@/lib/mis/model';
import { hexOf, REPORT } from '@/lib/mis/report/brand';
import { sectionModel, ytdNote, type SectionModel, type TableCell } from '@/lib/mis/section-views';
import { chartKindsFor, exportQuery, SECTION_KEYS, type MisChartKind, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { SbcLogo } from '@/components/brand/SbcLogo';
import { ChartTypeSelect, SectionChart, ViewSelect } from '../dashboard/SectionChart';
import { detailsOf } from '../dashboard/slice-details';
import { periodRange } from '../MisHeader';

/**
 * The shared MIS page (`/mis/s/<token>`): the month's published MIS for the user's seniors,
 * read-only, laid out as the PDF and the Excel (owner, 2 Dec 2026: "the page when we share the
 * link should be same as the pdf or excel, like side by side info"). Header with the logos, title,
 * period and YTD; five KPI tiles with orange icons; the three sections always side by side under
 * navy bands, each with its chart above its full table; the CFO notes strip. On a narrow screen the
 * page scrolls sideways rather than stacking, so it keeps the PDF's shape.
 *
 * Unlike the PDF it is live: each section has the Chart view and Chart type menus (the visitor's
 * own choices, kept in their browser), and Download PDF / Excel draw the files the same way. It
 * follows the report's colours (`src/lib/mis/report/brand.ts`), not the app's design system, and
 * never shows per-person pay. Nothing here writes to the MIS.
 */

export type SharedMisProps = { snapshot: MisSnapshot; orgName: string; month: string; seq: number; publishedAt: string; expiresAt: string | null };

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const C = {
  navy: hexOf(REPORT.navy),
  navyMid: hexOf(REPORT.navyMid),
  orange: hexOf(REPORT.orange),
  soft: hexOf(REPORT.orangeSoft),
  ink: hexOf(REPORT.ink),
  muted: hexOf(REPORT.muted),
  line: hexOf(REPORT.line),
  page: hexOf(REPORT.page),
  alt: hexOf(REPORT.rowAlt),
  up: hexOf(REPORT.positive),
  down: hexOf(REPORT.danger),
  info: hexOf(REPORT.info),
};
/**
 * The three section columns are equal (owner, 2 Dec 2026: "every chart should be placed side by
 * side with the same size, and the same for the tables"). Each section card spans the six row
 * tracks below and takes them as a subgrid, so the band, the menus, the chart title, the chart,
 * the table title and the table start on the same line in all three cards, and the cards end
 * together however many rows each table has.
 */
const COLS = 'repeat(3, minmax(0, 1fr))';
/**
 * The chart track is at least CHART_H tall, room for the donut with its legend, an eight-bar chart
 * and the step charts. A taller chart grows the track, and the subgrid grows it for all three, so
 * the three chart boxes always keep one top and one height; each chart is centred in its box.
 */
const CHART_H = 272;
const ROWS = `auto auto auto minmax(${CHART_H}px, auto) auto 1fr`;

/**
 * This page always looks like the light PDF, whatever the viewer's theme. The light tokens are
 * set on the page root by `data-theme="light"` (globals.css defines them for that attribute too,
 * and the nearest element's own declaration wins over the `.dark` values inherited from <html>);
 * `color-scheme: light` keeps native controls and their popups light. The menus are drawn here
 * in the report's colours, white with navy text and a ▾, so no browser paints them dark.
 */
const PAGE_CSS = `
.mis-share { color-scheme: light; }
.mis-share select {
  -webkit-appearance: none; appearance: none;
  height: 28px; padding: 0 24px 0 9px; border-radius: 6px;
  border: 1px solid ${hexOf(REPORT.line)}; background-color: #fff; color: ${hexOf(REPORT.navy)};
  font-size: 12.5px; font-weight: 500;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M0 0h10L5 6z' fill='%23${hexOf(REPORT.navy).slice(1)}'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 8px center; background-size: 9px 6px;
}
.mis-share select[aria-label^='Chart view'] { width: 172px; }
.mis-share select[aria-label^='Chart type'] { width: 88px; }
.mis-share select:focus-visible { outline: 2px solid ${hexOf(REPORT.orange)}; outline-offset: 1px; }
.mis-share select:disabled { opacity: 1; color: ${hexOf(REPORT.muted)}; background-color: #fff; cursor: default; }
.mis-share select option { background: #fff; color: ${hexOf(REPORT.navy)}; }
.mis-share label { color: ${hexOf(REPORT.ink)}; }
`;

function cellText(c: TableCell): string {
  if (c.format === 'text') return String(c.value ?? '');
  if (c.value === null) return '–';
  if (typeof c.value === 'string') return c.value;
  if (c.format === 'pct') return pct(c.value, 2);
  if (c.format === 'hours') return hours(c.value);
  return exact(c.value);
}

function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

type Tile = { icon: string; label: string; value: string; change: string | null; up: boolean | null; negative?: boolean };

function tiles(snap: MisSnapshot): Tile[] {
  const k = snap.kpis;
  const p = k.previous;
  const vs = `vs ${monthLabel(previousMonth(snap.month))}`;
  const amount = (icon: string, label: string, now: number, before: number | undefined): Tile => {
    if (!p || before === undefined) return { icon, label, value: exact(now), change: null, up: null, negative: now < 0 };
    const d = now - before;
    const share = before ? ` (${d >= 0 ? '+' : '−'}${Math.abs((d / Math.abs(before)) * 100).toFixed(1)}%)` : '';
    return { icon, label, value: exact(now), change: `${d >= 0 ? '+' : '−'}${exact(Math.abs(d))}${share} ${vs}`, up: Math.abs(d) < 0.005 ? null : d > 0, negative: now < 0 };
  };
  let margin: Tile = { icon: '%', label: 'EBITDA %', value: pct(k.ebitdaPct, 2), change: null, up: null };
  if (p && k.ebitdaPct !== null && p.ebitdaPct !== null) {
    const d = (k.ebitdaPct - p.ebitdaPct) * 100;
    margin = { ...margin, change: `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)} pts ${vs}`, up: Math.abs(d) < 0.005 ? null : d > 0 };
  }
  return [
    amount('₹', 'Revenue', k.revenue, p?.revenue),
    amount('E', 'EBITDA', k.ebitda, p?.ebitda),
    margin,
    amount('P', 'PAT', k.pat, p?.pat),
    amount('B', 'Cash & Bank', k.cashClosing, p?.cashClosing),
  ];
}

/** The three tables share one look: a header three short lines tall and one row height. */
function Table({ m }: { m: SectionModel }) {
  return (
    <table className="w-full border-collapse text-[10.5px] leading-[1.2] tabular-nums">
      <thead>
        <tr style={{ background: C.navy, color: '#fff' }}>
          {m.head.map((h, i) => (
            <th key={`${h}-${i}`} className={`h-10 px-[3px] py-0.5 align-middle text-[10px] font-semibold ${i ? 'text-right' : 'min-w-[88px] text-left'}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {m.rows.map((r, n) => {
          const strong = r.kind === 'total' || r.kind === 'subtotal';
          return (
            <tr
              key={n}
              className="h-6"
              style={{
                background: strong ? C.soft : n % 2 ? C.alt : undefined,
                color: r.kind === 'rest' ? C.muted : C.ink,
                fontWeight: strong ? 700 : 400,
                borderTop: r.kind === 'total' ? `1px solid ${C.orange}` : undefined,
                borderBottom: `1px solid ${C.line}`,
              }}
            >
              {r.cells.map((c, i) => (
                <td
                  key={i}
                  className={`px-[3px] py-0.5 ${i && c.format !== 'text' ? 'whitespace-nowrap text-right' : 'text-left'}`}
                  style={typeof c.value === 'number' && c.value < -0.005 && c.format !== 'text' ? { color: C.down } : undefined}
                >
                  {cellText(c)}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Section<K extends MisSectionKey>({
  snap,
  section,
  view,
  kind,
  onView,
  onChart,
}: {
  snap: MisSnapshot;
  section: K;
  view: MisViews[K];
  kind: MisChartKind | undefined;
  onView: (v: MisViews[K]) => void;
  onChart: (k: MisChartKind) => void;
}) {
  const m = sectionModel(snap, section, view, kind);
  const kinds = chartKindsFor(section, view);
  return (
    <section className="grid min-w-0 overflow-hidden rounded-md bg-white" style={{ border: `1px solid ${C.line}`, gridRow: 'span 6', gridTemplateRows: 'subgrid', rowGap: 0 }} aria-label={m.title}>
      <h2 className="flex items-center text-[13.5px] font-bold text-white" style={{ background: C.navy, borderBottom: `3px solid ${C.orange}` }}>
        <span className="mr-2 px-2.5 py-2" style={{ background: C.orange }} aria-hidden>
          {section === 'org' ? '▮' : section === 'clients' ? '●' : '◆'}
        </span>
        Profitability – {m.title.replace(' level', ' Level')}
      </h2>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-2 print:hidden">
        <ViewSelect section={section} value={m.view as typeof view} onChange={onView} label={m.title} options={m.viewMenu} />
        <ChartTypeSelect kinds={kinds} value={m.chartKind ?? kinds[0]} onChange={onChart} label={m.title} />
      </div>
      {m.empty ? (
        <p className="px-3 py-8 text-center text-[13px]" style={{ color: C.muted, gridRow: 'span 4' }}>
          {m.empty}
        </p>
      ) : (
        <>
          <h3 className="px-3 pb-1 pt-2 text-[12px] font-bold" style={{ color: C.navy }}>
            {m.chartTitle}
          </h3>
          {/* Every section's chart sits in a box of the same height, centred, so the three line up. */}
          <div className="flex items-center justify-center px-3">
            <div className="w-full">
              <SectionChart chart={m.chart} bands={m.bands} compact details={detailsOf(m)} />
            </div>
          </div>
          <h3 className="mx-2 mb-1 mt-2 self-end border-l-4 pl-1.5 text-[12.5px] font-bold" style={{ color: C.navy, borderColor: C.orange }}>
            {m.tableTitle}
          </h3>
          <div className="overflow-x-auto px-2 pb-2">
            <Table m={m} />
            {m.note ? (
              <p className="mt-1 text-[10.5px]" style={{ color: C.muted }}>
                {m.note}
              </p>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

/** "Late entries for <month>": last month's changes after its close, as in the PDF's last page. */
function LateEntries({ late }: { late: MisLateEntries }) {
  const signed = (n: number) => `${n > 0 ? '+' : ''}${exact(n)}`;
  const th = 'px-3 py-1.5 text-left text-[12px] font-bold';
  const td = 'px-3 py-1.5 text-[13px]';
  return (
    <section className="overflow-hidden rounded-md bg-white" style={{ border: `1px solid ${C.line}` }}>
      <h2 className="px-3 py-2 text-[14px] font-bold" style={{ color: C.navy, borderBottom: `2px solid ${C.orange}` }}>
        {lateEntriesTitle(late.month)}
      </h2>
      <table className="w-full border-collapse">
        <thead style={{ background: '#E9EEF5', color: C.navy }}>
          <tr>
            <th className={th}>Item</th>
            <th className={th}>Head</th>
            <th className={`${th} text-right`}>In the closed report</th>
            <th className={`${th} text-right`}>Now</th>
            <th className={`${th} text-right`}>Change</th>
          </tr>
        </thead>
        <tbody>
          {late.items.map((i) => (
            <tr key={i.key} style={{ borderTop: `1px solid ${C.line}` }}>
              <td className={td}>{i.label}</td>
              <td className={td} style={{ color: C.muted }}>
                {i.group}
              </td>
              <td className={`${td} text-right tabular-nums`}>{exact(i.before)}</td>
              <td className={`${td} text-right tabular-nums`}>{exact(i.after)}</td>
              <td className={`${td} text-right font-semibold tabular-nums`} style={{ color: i.change < 0 ? C.down : C.ink }}>
                {signed(i.change)}
              </td>
            </tr>
          ))}
          {(
            [
              ['Net effect on EBITDA', late.ebitda],
              ['Net effect on PAT', late.pat],
            ] as const
          ).map(([label, value]) => (
            <tr key={label} style={{ borderTop: `1px solid ${C.navy}` }}>
              <td className={`${td} font-bold`} colSpan={4} style={{ color: C.navy }}>
                {label}
              </td>
              <td className={`${td} text-right font-bold tabular-nums`} style={{ color: value < 0 ? C.down : C.navy }}>
                {signed(value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-3 py-2 text-[11px]" style={{ color: C.muted }}>
        {lateEntriesNote(late)}
      </p>
    </section>
  );
}

function Notes({ notes }: { notes: MisSnapshot['notes'] }) {
  const ordered = [...notes.filter((n) => n.flag === 'needs_decision'), ...notes.filter((n) => n.flag !== 'needs_decision')];
  const tone = (flag: string, i: number) => (flag === 'needs_decision' ? C.down : [C.info, C.up, C.orange][i % 3]);
  return (
    <section className="flex gap-3 rounded-md bg-white p-2" style={{ border: `1px solid ${C.line}` }} aria-label="CFO notes">
      <h2 className="flex w-52 shrink-0 items-center rounded px-3 py-2 text-[13.5px] font-bold text-white" style={{ background: C.navy }}>
        CFO Management Notes &amp; Action Items
      </h2>
      {ordered.length ? (
        ordered.map((n, i) => (
          <div key={i} className="min-w-0 flex-1 pl-3 text-[12.5px]" style={{ borderLeft: `1px solid ${C.line}`, color: C.ink }}>
            <b className="block text-[13px]" style={{ color: tone(n.flag, i) }}>
              {n.flag === 'needs_decision' ? 'Needs Decision' : n.category.charAt(0).toUpperCase() + n.category.slice(1)}
            </b>
            {n.text}
          </div>
        ))
      ) : (
        <p className="self-center text-[12.5px]" style={{ color: C.muted }}>
          No CFO notes were accepted for this month.
        </p>
      )}
    </section>
  );
}

export function SharedMisView({ shared, token }: { shared: SharedMisProps; token: string }) {
  const { views, charts, setView, setChart } = useMisViews();
  const snap = shared.snapshot;
  const ytd = snap.ytd;
  const missing = ytd ? ytdNote(ytd) : null;
  const href = (kind: 'pdf' | 'report') => `/api/public/mis/${encodeURIComponent(token)}/export?kind=${kind}&${exportQuery(views, charts)}`;
  const button = 'inline-flex h-9 items-center rounded-md px-3.5 text-[13px] font-semibold';
  return (
    <div data-theme="light" className="mis-share min-h-screen overflow-x-auto" style={{ background: C.page, color: C.ink, colorScheme: 'light' }}>
      <style>{PAGE_CSS}</style>
      {/* Never narrower than the PDF's shape: a small screen scrolls sideways instead of stacking. */}
      <div className="mx-auto flex min-w-[1320px] max-w-[1640px] flex-col gap-3 p-4">
        <header className="flex items-center gap-4">
          <SbcLogo variant="lockup" surface="light" size={34} decorative={false} />
          <span className="h-9 w-px" style={{ background: C.line }} aria-hidden />
          {/* eslint-disable-next-line @next/next/no-img-element -- a static brand lockup, as the PDF shows it */}
          <img src="/client-portal/vcfo-logo-on-white.webp" alt="VCFO Suite" className="h-9 w-auto" />
          <div className="ml-3">
            <h1 className="text-[24px] font-bold leading-tight" style={{ color: C.navy }}>
              Monthly MIS Dashboard
            </h1>
            <p className="text-[14px] font-semibold" style={{ color: C.navyMid }}>
              {shared.orgName}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-4">
            <div className="pl-3 text-[12px] leading-snug" style={{ borderLeft: `2px solid ${C.orange}` }}>
              <b className="block text-[16px]" style={{ color: C.navy }}>
                {monthLong(shared.month)}
              </b>
              Period: {periodRange(shared.month)} ·{' '}
              {snap.report ? (
                <b style={{ color: snap.report.state === 'closed' ? C.navy : C.orange }}>{reportStatusLabel(shared.month, snap.report)}</b>
              ) : (
                `Version v${shared.seq}, published ${DATE.format(new Date(shared.publishedAt))}`
              )}
              <br />
              {ytd ? `YTD: ${periodRange(ytd.from, ytd.to)}  |  ` : ''}Currency: INR (₹)
              {missing ? (
                <span className="block font-semibold" style={{ color: C.down }}>
                  {missing}
                </span>
              ) : null}
            </div>
            <div className="flex gap-2 print:hidden">
              <a href={href('pdf')} className={button} style={{ background: C.orange, color: '#fff' }}>
                Download PDF
              </a>
              <a href={href('report')} className={button} style={{ border: `1.5px solid ${C.navy}`, color: C.navy, background: '#fff' }}>
                Download Excel
              </a>
            </div>
          </div>
        </header>

        <div className="grid grid-cols-5 gap-3">
          {tiles(snap).map((t) => (
            <div key={t.label} className="flex items-center gap-3 rounded-md bg-white px-3 py-2" style={{ border: `1px solid ${C.line}` }}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold text-white" style={{ background: C.orange }} aria-hidden>
                {t.icon}
              </span>
              <div className="min-w-0">
                <p className="text-[12px] font-bold" style={{ color: C.navy }}>
                  {t.label}
                </p>
                <p className="text-[20px] font-bold leading-tight" style={{ color: t.negative ? C.down : C.navy }}>
                  {t.value}
                </p>
                <p className="text-[11px] font-semibold" style={{ color: t.up === null ? C.muted : t.up ? C.up : C.down }}>
                  {t.change ? `${t.up === null ? '' : t.up ? '▲ ' : '▼ '}${t.change}` : 'No earlier month'}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="grid gap-x-3" style={{ gridTemplateColumns: COLS, gridTemplateRows: ROWS }}>
          {SECTION_KEYS.map((key) => (
            <Section key={key} snap={snap} section={key} view={views[key]} kind={charts[key]} onView={(v) => setView(key, v as never)} onChart={(k) => setChart(key, k)} />
          ))}
        </div>

        <Notes notes={snap.notes} />
        {snap.lateEntries?.items.length ? <LateEntries late={snap.lateEntries} /> : null}
        <p className="text-[11px]" style={{ color: C.muted }}>
          Shared by SBC from VCFO Suite · read-only · every amount exact · changing a chart here changes it only for you, and the downloads follow your choices
          {shared.expiresAt ? ` · link works until ${DATE.format(new Date(shared.expiresAt))}` : ''}
        </p>
      </div>
    </div>
  );
}
