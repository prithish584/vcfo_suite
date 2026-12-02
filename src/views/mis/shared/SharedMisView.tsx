'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useMisViews } from '@/hooks/use-mis-views';
import type { MisSnapshot } from '@/lib/mis/model';
import { sectionModel } from '@/lib/mis/section-views';
import { exportQuery, isSectionKey, isViewOf, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { DashboardView } from '../dashboard/DashboardTab';
import { SectionPanel } from '../dashboard/SectionPanel';
import { MisHeader } from '../MisHeader';

/**
 * The shared MIS page (`/mis/s/<token>`, owner, 2 Dec 2026): the month's published MIS for the
 * user's seniors, read-only. They see the same dashboard as staff (KPI tiles and the three sections
 * with Chart view and Chart type), the CFO notes, and download the PDF or Excel drawn the way they
 * chose on screen. "Full table" opens one section at full width on the same page (`?expand=`).
 * Their choices are kept in their own browser; nothing here writes to the MIS.
 */

export type SharedMisProps = { snapshot: MisSnapshot; orgName: string; month: string; seq: number; publishedAt: string; expiresAt: string | null };

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function Notes({ notes }: { notes: MisSnapshot['notes'] }) {
  const ordered = [...notes.filter((n) => n.flag === 'needs_decision'), ...notes.filter((n) => n.flag !== 'needs_decision')];
  if (!ordered.length) return null;
  return (
    <section className="rounded-lg border border-line bg-surface-raised p-4" aria-label="CFO notes">
      <h2 className="mb-2 text-[14px] font-semibold text-ink">CFO notes</h2>
      <ul className="flex flex-col gap-2">
        {ordered.map((n, i) => (
          <li key={i} className="grid gap-1 text-[13px] sm:grid-cols-[9rem_minmax(0,1fr)]">
            <span className={n.flag === 'needs_decision' ? 'font-semibold text-danger' : 'font-semibold text-brand-text'}>
              {n.flag === 'needs_decision' ? 'Needs decision' : n.category.charAt(0).toUpperCase() + n.category.slice(1)}
            </span>
            <span className="text-ink">{n.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SharedMisView({ shared, token }: { shared: SharedMisProps; token: string }) {
  const params = useSearchParams();
  const pathname = usePathname() ?? `/mis/s/${token}`;
  const { views, charts, setView, setChart } = useMisViews();
  const snap = shared.snapshot;
  const href = (kind: 'pdf' | 'report') => `/api/public/mis/${encodeURIComponent(token)}/export?kind=${kind}&${exportQuery(views, charts)}`;
  const expandParam = params.get('expand');
  const expand: MisSectionKey | null = isSectionKey(expandParam) ? expandParam : null;
  const expandHref = (section: MisSectionKey, view: string) => `${pathname}?${new URLSearchParams({ expand: section, view }).toString()}`;

  const controls = (
    <>
      <span className="text-[13px] text-ink-muted">
        Version v{shared.seq} · published {DATE.format(new Date(shared.publishedAt))}
        {shared.expiresAt ? ` · link works until ${DATE.format(new Date(shared.expiresAt))}` : ''}
      </span>
      <span className="ml-auto flex flex-wrap gap-2 print:hidden">
        <Button asChild size="sm">
          <a href={href('pdf')}>Download PDF</a>
        </Button>
        <Button asChild size="sm" variant="secondary">
          <a href={href('report')}>Download Excel</a>
        </Button>
      </span>
    </>
  );

  if (expand) {
    const viewParam = params.get('view');
    const view = (isViewOf(expand, viewParam) ? viewParam : views[expand]) as MisViews[typeof expand];
    return (
      <div className="mx-auto flex max-w-[1600px] flex-col gap-3 p-4 md:p-6">
        <MisHeader orgName={shared.orgName} month={shared.month} ytd={snap.ytd}>
          <a href={pathname} className="text-[13px] font-medium text-brand-text hover:underline">
            ‹ Back to the MIS
          </a>
          {controls}
        </MisHeader>
        <SectionPanel model={sectionModel(snap, expand, view, charts[expand])} section={expand} view={view} onView={(v) => setView(expand, v)} onChart={(k) => setChart(expand, k)} large />
      </div>
    );
  }
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-3 p-4 md:p-6">
      <MisHeader orgName={shared.orgName} month={shared.month} ytd={snap.ytd}>
        {controls}
      </MisHeader>
      <DashboardView snapshot={snap} expandHref={expandHref} />
      <Notes notes={snap.notes} />
      <p className="text-[11.5px] text-ink-muted">Shared by SBC from VCFO Suite. Read-only: changing a chart here changes it only for you, and the downloads follow your choices.</p>
    </div>
  );
}
