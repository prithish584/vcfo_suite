'use client';

import type { ReactNode } from 'react';
import { SbcLogo } from '@/components/brand/SbcLogo';
import { ytdNote } from '@/lib/mis/section-views';
import type { MisYtd } from '@/lib/mis/ytd';
import { monthLong } from './format';

/**
 * The top of every MIS page, as the seniors' reference has it (owner, 2 Dec 2026: "the part in the
 * 3rd screenshot should go up"): the SBC and VCFO Suite logos, "Monthly MIS Dashboard" and the
 * client on the left, the month, period and YTD on the right, and the page's controls (client,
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

export function MisHeader({ orgName, month, ytd, children }: { orgName: string; month: string; ytd?: MisYtd | null; children?: ReactNode }) {
  const missing = ytd ? ytdNote(ytd) : null;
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
        <div className="ml-auto text-right text-[12.5px] leading-snug text-ink-muted">
          <p className="text-[14px] font-semibold text-ink">{monthLong(month)}</p>
          <p>
            Period {periodRange(month)}
            {ytd ? ` · YTD ${periodRange(ytd.from, ytd.to)}` : ''} · INR (₹), exact
          </p>
          {missing ? <p className="font-medium text-warning">{missing}</p> : null}
        </div>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-4 py-2">{children}</div> : null}
    </header>
  );
}
