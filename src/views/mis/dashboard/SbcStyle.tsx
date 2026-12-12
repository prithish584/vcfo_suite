'use client';

import { Banknote, ChartColumnBig, Coins, Landmark, Layers, MessageSquareWarning, Network, Percent, Target, TrendingUp, Users, Wallet, type LucideIcon } from 'lucide-react';
import type { MisSnapshot, NoteCategory } from '@/lib/mis/model';
import type { MisSectionKey } from '@/lib/mis/views';
import type React from 'react';
import { cn } from '@/lib/utils';
import { exact, monthLabel, pct } from '../format';

/**
 * MIS — the branded "SBC" dashboard look (owner, 3 Dec 2026, from the seniors' poster mock-up),
 * tried on the demo books first (MisSettings.dashboardStyle = 'sbc'). It changes only the look:
 * KPI tiles with a round icon and the change in rupees and %, navy section banners with an orange
 * icon, navy table headings with the total row highlighted, and the CFO notes as a strip. The
 * figures are the same snapshot the standard dashboard draws.
 */

/** The trial chart palette (SBC navy and orange, then blue, teal, gold, plum), as the chart colour variables the dashboard's charts read. */
export const SBC_CHART_VARS = { '--data-1': '31.6% 0.089 260', '--data-2': '59.6% 0.122 243', '--data-3': '67.4% 0.179 45', '--data-4': '64.6% 0.118 174', '--data-5': '68.2% 0.137 92', '--data-6': '48.1% 0.153 315' } as React.CSSProperties;

export const SBC = {
  navy: 'bg-[#0b2a5b] text-white',
  orange: 'bg-[#f58220] text-white',
  totalRow: 'bg-[#fde7cf] font-semibold text-[#0b2a5b]',
  subtotalRow: 'bg-[#fff4e8] font-semibold',
  head: 'bg-[#0b2a5b] text-white',
};

const SECTION_ICON: Record<MisSectionKey, LucideIcon> = { org: Network, clients: Users, lines: Layers };
const SECTION_TITLE: Record<MisSectionKey, string> = {
  org: 'Profitability – Organisational Level',
  clients: 'Profitability – Client Level',
  lines: 'Profitability – Service Line Level',
};

/** The section's navy banner: an orange icon block, then the title. */
export function SbcBanner({ section }: { section: MisSectionKey }) {
  return <SbcBand title={SECTION_TITLE[section]} icon={SECTION_ICON[section]} />;
}

/** The navy banner of any SBC-style section: a slanted orange icon block, the title, and optional controls on the right. */
export function SbcBand({ title, icon: Icon, right, className }: { title: string; icon: LucideIcon; right?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex h-10 items-stretch overflow-hidden rounded-t-xl', SBC.navy, className)}>
      <span className={cn('flex w-12 shrink-0 items-center justify-center [clip-path:polygon(0_0,100%_0,80%_100%,0_100%)]', SBC.orange)} aria-hidden>
        <Icon size={18} strokeWidth={2.2} />
      </span>
      <h3 className="flex min-w-0 items-center truncate px-2 text-[15px] font-semibold tracking-[0.01em]">{title}</h3>
      {right ? <div className="ml-auto flex items-center pr-3">{right}</div> : null}
    </div>
  );
}

type Tile = { label: string; value: string; icon: LucideIcon; tint: string; change: string | null; up: boolean | null; danger?: boolean };

function KpiTile({ t }: { t: Tile }) {
  const Icon = t.icon;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-raised px-3.5 py-3 shadow-sm">
      <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-full text-white', t.tint)} aria-hidden>
        <Icon size={22} strokeWidth={2.1} />
      </span>
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-[#0b2a5b] dark:text-ink">{t.label}</div>
        <div className={cn('truncate text-[21px] font-bold leading-tight tabular-nums text-[#0b2a5b] dark:text-ink', t.danger && 'text-danger dark:text-danger')}>{t.value}</div>
        {t.change ? (
          <div className={cn('truncate text-[11.5px] font-medium tabular-nums', t.up ? 'text-[#138a3e]' : 'text-danger')}>
            {t.up ? '▲' : '▼'} {t.change}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function signedMoney(n: number): string {
  return `${n < 0 ? '−' : '+'}${exact(Math.abs(n))}`;
}

/** "+₹1,97,495 (+3.9%) vs Oct-26", or null with no last month. */
function moneyChange(now: number, before: number | null | undefined, vs: string): { text: string | null; up: boolean | null } {
  if (before === null || before === undefined) return { text: null, up: null };
  const d = now - before;
  const share = before ? ` (${d < 0 ? '−' : '+'}${Math.abs((d / Math.abs(before)) * 100).toFixed(1)}%)` : '';
  return { text: `${signedMoney(d)}${share} ${vs}`, up: d >= 0 };
}

/** The five KPI tiles: Revenue, EBITDA, EBITDA %, PAT and Cash & Bank, each with its change on last month. */
export function SbcKpiStrip({ snapshot }: { snapshot: MisSnapshot }) {
  const k = snapshot.kpis;
  const p = k.previous;
  const [y, m] = snapshot.month.split('-').map(Number);
  const prevMonth = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
  const vs = `vs ${monthLabel(prevMonth)}`;
  const rev = moneyChange(k.revenue, p?.revenue, vs);
  const ebitda = moneyChange(k.ebitda, p?.ebitda, vs);
  const pat = moneyChange(k.pat, p?.pat, vs);
  const cash = moneyChange(k.cashClosing, p?.cashClosing, vs);
  const pts = k.ebitdaPct !== null && p?.ebitdaPct !== null && p?.ebitdaPct !== undefined ? (k.ebitdaPct - p.ebitdaPct) * 100 : null;
  const tiles: Tile[] = [
    { label: 'Revenue', value: exact(k.revenue), icon: Coins, tint: 'bg-[#f58220]', change: rev.text, up: rev.up },
    { label: 'EBITDA', value: exact(k.ebitda), icon: ChartColumnBig, tint: 'bg-[#f58220]', change: ebitda.text, up: ebitda.up, danger: k.ebitda < 0 },
    { label: 'EBITDA %', value: pct(k.ebitdaPct, 2), icon: Percent, tint: 'bg-[#f58220]', change: pts === null ? null : `${pts < 0 ? '−' : '+'}${Math.abs(pts).toFixed(2)} ppts ${vs}`, up: pts === null ? null : pts >= 0 },
    { label: 'PAT', value: exact(k.pat), icon: Target, tint: 'bg-[#f58220]', change: pat.text, up: pat.up, danger: k.pat < 0 },
    { label: 'Cash & Bank', value: exact(k.cashClosing), icon: Landmark, tint: 'bg-[#f58220]', change: cash.text, up: cash.up },
  ];
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {tiles.map((t) => (
        <KpiTile key={t.label} t={t} />
      ))}
    </div>
  );
}

const NOTE_TITLE: Record<NoteCategory, string> = {
  margin: 'Margin',
  lines: 'Service lines',
  customers: 'Clients',
  salaries: 'Salaries',
  cash: 'Cash',
  checks: 'Checks',
  tax: 'Tax',
  other: 'Note',
};
const NOTE_ICON: Record<NoteCategory, LucideIcon> = {
  margin: TrendingUp,
  lines: Layers,
  customers: Users,
  salaries: Banknote,
  cash: Wallet,
  checks: Target,
  tax: Landmark,
  other: MessageSquareWarning,
};

/** The month's accepted CFO notes as one strip under the sections; "Needs decision" notes first. */
export function SbcNotesStrip({ snapshot }: { snapshot: MisSnapshot }) {
  const notes = [...snapshot.notes].sort((a, b) => Number(b.flag === 'needs_decision') - Number(a.flag === 'needs_decision')).slice(0, 4);
  if (!notes.length) return null;
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface-raised shadow-sm md:flex-row">
      <div className={cn('flex shrink-0 items-center gap-2.5 px-4 py-3 md:w-56', SBC.navy)}>
        <span className={cn('flex size-9 items-center justify-center rounded-lg', SBC.orange)} aria-hidden>
          <MessageSquareWarning size={18} />
        </span>
        <span className="text-[14px] font-semibold leading-tight">CFO Management Notes &amp; Action Items</span>
      </div>
      <ul className="grid flex-1 divide-y divide-line-soft md:grid-flow-col md:auto-cols-fr md:divide-x md:divide-y-0">
        {notes.map((n, i) => {
          const decide = n.flag === 'needs_decision';
          const Icon = decide ? Target : NOTE_ICON[n.category];
          return (
            <li key={i} className="flex gap-2.5 px-4 py-3">
              <Icon size={20} className={cn('mt-0.5 shrink-0', decide ? 'text-danger' : 'text-[#1f6fd1]')} aria-hidden />
              <div className="min-w-0">
                <div className={cn('text-[13px] font-semibold', decide ? 'text-danger' : 'text-[#0b2a5b] dark:text-ink')}>{decide ? 'Needs decision' : NOTE_TITLE[n.category]}</div>
                <p className="text-[12px] leading-snug text-ink-2">{n.text}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
