'use client';

import type { ReactNode } from 'react';
import { RecordTile } from '@/components/incorporation/RecordHead';
import styles from './intern-engagement-overview.module.css';

/**
 * Intern project overview chrome — company name + CC, then phase list.
 *
 * VCFO Spectrum (C-0108): a plain record head with no grey band and no back link (R-09): the
 * company tile, the 28px name, the stage chip, the client email and the CC control, then the
 * record's numbers line. The tile takes the client's identity colour (R-35).
 */
export function InternEngagementOverview({
  companyName,
  clientEmail,
  engagementId,
  badge,
  meta,
  actions,
  stats,
  children,
}: {
  companyName: string;
  /** Portal client's login email; absent on legacy rows without a linked client user. */
  clientEmail?: string | null;
  engagementId: string;
  /** Chip after the name, such as the stage. */
  badge?: ReactNode;
  /** The muted line under the name; the client email when absent. */
  meta?: ReactNode;
  /** Buttons at the right of the head, before the CC control. */
  actions?: ReactNode;
  /** The numbers line under the head (step, now). */
  stats?: ReactNode;
  children: ReactNode;
}) {
  const email = clientEmail?.trim();
  return (
    <div className={styles.page}>
      {/* Owner taste pass: one compact identity line; SharePoint and CC live in the Settings tab. */}
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <RecordTile name={companyName} identityId={engagementId} size={30} />
          <h1 className="min-w-0 truncate text-[15px] font-medium text-ink" title={email ?? undefined}>
            {companyName}
          </h1>
          {badge}
        </div>
        {stats}
        {actions ? <div className="ml-auto flex flex-none items-center gap-2">{actions}</div> : null}
        {meta ? <div className="basis-full">{meta}</div> : null}
      </header>
      <div className={styles.body}>{children}</div>
    </div>
  );
}

export function InternOverviewSyncNotice({ children }: { children: ReactNode }) {
  return <div className={styles.sync}>{children}</div>;
}
