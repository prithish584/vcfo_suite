'use client';

import type { ReactNode } from 'react';
import { SbcLogo } from '@/components/brand/SbcLogo';
import type { MisYtd } from '@/lib/mis/ytd';
import { cn } from '@/lib/utils';
import { monthLabel, monthLong } from './format';

/**
 * The top of every MIS page, as the seniors' reference has it (owner, 2 Dec 2026: "the part in the
 * 3rd screenshot should go up"): the SBC and VCFO Suite logos, "Monthly MIS Dashboard" and the
 * client on the left, the month and the YTD month strip on the right, and the page's controls (client,
 * month, Upload data, status, Export, Send email, the team buttons) along the bottom of the same
 * card, so the top of the page has no empty band.
 */

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11" → "1-Nov-2026 to 30-Nov-2026"; with `to`, from the first month's first day to the last month's last day. */
export function periodRange(from: string, to: string = from): string {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `1-${MON[fm - 1]}-${fy} to ${last}-${MON[tm - 1]}-${ty}`;
}

/** "2026-10" → "1–31 Oct 2026", the month on one short line. */
export function shortRange(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `1–${new Date(Date.UTC(y, m, 0)).getUTCDate()} ${MON[m - 1]} ${y}`;
}

/**
 * The months of the financial year up to the month on screen, each with whether its figures are in:
 * the same YTD the "YTD excludes …" sentence was built from (`MisYtd.missing`, `src/lib/mis/ytd.ts`).
 * Pure.
 */
export function ytdStrip(month: string, ytd: MisYtd): { fy: string; months: Array<{ month: string; short: string; in: boolean }>; done: number } {
  const [fy0, fm0] = ytd.from.split('-').map(Number);
  const [ty, tm] = month.split('-').map(Number);
  // At most the twelve months of one year, from its first month to the month on screen.
  const count = Math.min(12, Math.max(0, (ty - fy0) * 12 + (tm - fm0) + 1));
  const months = Array.from({ length: count }, (_, i) => {
    const y = fy0 + Math.floor((fm0 - 1 + i) / 12);
    const m = ((fm0 - 1 + i) % 12) + 1;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    return { month: key, short: MON[m - 1], in: !ytd.missing.includes(key) };
  });
  return { fy: `FY ${fy0}-${String(fy0 + 1).slice(2)}`, months, done: months.filter((x) => x.in).length };
}

/**
 * The month block on the header's right (owner, 3 Dec 2026, option A): the month in bold over its
 * dates, a thin divider, then "YTD FY 2026-27 · N of M months in" over one pill per month of the
 * year so far, green where the month's figures are in and grey where they are not. It replaces the
 * three long lines (period, YTD range and the "YTD excludes …" sentence); each pill says its month's
 * state on hover.
 */
function MonthBlock({ month, ytd }: { month: string; ytd?: MisYtd | null }) {
  const strip = ytd ? ytdStrip(month, ytd) : null;
  return (
    <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="text-right leading-snug">
        <p className="text-[15px] font-semibold text-ink">{monthLong(month)}</p>
        <p className="text-[12px] text-ink-muted">{shortRange(month)} · ₹ exact</p>
      </div>
      {strip ? (
        <>
          <span className="hidden h-9 w-px bg-line sm:block" aria-hidden />
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              YTD {strip.fy} · {strip.done} of {strip.months.length} months in
            </p>
            <ul className="mt-1 flex flex-wrap gap-1" aria-label={`YTD ${strip.fy}`}>
              {strip.months.map((x) => {
                const state = `${monthLabel(x.month)}: ${x.in ? 'figures in' : 'no figures uploaded'}`;
                return (
                  <li
                    key={x.month}
                    title={state}
                    aria-label={state}
                    className={cn('rounded px-1.5 py-0.5 text-[11.5px] font-semibold', x.in ? 'bg-positive text-on-brand' : 'bg-surface-sunken text-ink-muted')}
                  >
                    {x.short}
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function MisHeader({ orgName, month, ytd, children }: { orgName: string; month: string; ytd?: MisYtd | null; children?: ReactNode }) {
  return (
    <header className="flex flex-col rounded-lg border border-line bg-surface-raised">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
        <div className="flex items-center gap-3">
          <SbcLogo variant="lockup" size={28} decorative={false} />
          <span className="h-7 w-px bg-line" aria-hidden />
          {/* eslint-disable-next-line @next/next/no-img-element -- a static brand lockup, as the sidebar shows it */}
          <img src="/client-portal/vcfo-logo-on-white.webp" alt="VCFO Suite" className="h-6 w-auto dark:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element -- the same lockup for the dark theme */}
          <img src="/client-portal/vcfo-logo-on-black.webp" alt="VCFO Suite" className="hidden h-6 w-auto dark:block" />
        </div>
        <div className="min-w-0">
          <h1 className="text-[18px] font-semibold leading-tight text-ink">Monthly MIS Dashboard</h1>
          <p className="text-[13px] text-ink-2">{orgName}</p>
        </div>
        <MonthBlock month={month} ytd={ytd} />
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-4 py-2">{children}</div> : null}
    </header>
  );
}
