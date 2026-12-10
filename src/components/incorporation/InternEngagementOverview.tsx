'use client';

import type { ReactNode } from 'react';
import styles from './intern-engagement-overview.module.css';

/**
 * Intern project overview chrome — company name + CC, then phase list.
 *
 * Owner decision: no identity or numbers strip on the record (the name is in the top bar). The
 * head keeps only the muted people line and any actions; the name stays as a screen-reader heading.
 */
export function InternEngagementOverview({
  companyName,
  meta,
  actions,
  children,
}: {
  companyName: string;
  /** The muted people line (manager and project lead). */
  meta?: ReactNode;
  /** Buttons at the right of the head. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <h1 className="sr-only">{companyName}</h1>
      {meta || actions ? (
        <header className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {meta ? <div className="min-w-0">{meta}</div> : null}
          {actions ? <div className="ml-auto flex flex-none items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={styles.body}>{children}</div>
    </div>
  );
}

export function InternOverviewSyncNotice({ children }: { children: ReactNode }) {
  return <div className={styles.sync}>{children}</div>;
}
