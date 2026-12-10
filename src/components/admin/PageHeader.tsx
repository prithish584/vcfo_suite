'use client';

import { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { pageTitleRepeatsTrail } from '@/components/shell/shell-crumbs';

interface Props {
  title: string;
  /** Shown beside the title, and only when `titleVisible` is set. */
  subtitle?: ReactNode;
  /** Kept for callers; no longer painted. */
  eyebrow?: string;
  /** Kept for callers; the card header no longer paints a rail. */
  accent?: string;
  /** Kept for callers; the page head paints no icon. */
  icon?: LucideIcon;
  actions?: ReactNode;
  /** Extra block inside the header card (compose, filters). */
  footer?: ReactNode;
  /**
   * Show the title as a compact line. Only for a page whose title names something the top bar
   * does not (a person, "Edit project"); otherwise the breadcrumb names the page and the title
   * stays a screen-reader heading.
   */
  titleVisible?: boolean;
}

/**
 * The page head. The top bar's breadcrumb names the page, so the title is a screen-reader
 * heading and the only visible parts are the page's own actions (and, when asked, a compact
 * title line for a record the crumb does not name).
 */
export function PageHeader({ title, subtitle, actions, footer, titleVisible }: Props) {
  const pathname = usePathname();
  const showTitle = Boolean(titleVisible) && !pageTitleRepeatsTrail(title, pathname);

  const heading = showTitle ? (
    <h1 className="min-w-0 truncate text-[15px] font-medium leading-tight text-ink">{title}</h1>
  ) : (
    <h1 className="sr-only">{title}</h1>
  );

  if (!showTitle && !actions && !footer) {
    return heading;
  }

  return (
    <header className="mb-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {showTitle ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
            {heading}
            {subtitle ? <div className="text-[13px] text-ink-muted">{subtitle}</div> : null}
          </div>
        ) : (
          heading
        )}
        {actions ? (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>
        ) : null}
      </div>
      {footer ? (
        <div className="mt-3 rounded-md border-1.5 border-line bg-surface-raised px-5 py-4 sm:px-6">{footer}</div>
      ) : null}
    </header>
  );
}
