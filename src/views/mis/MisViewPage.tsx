'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useDraftMonth } from '@/hooks/use-mis';
import { useMisViews } from '@/hooks/use-mis-views';
import { sectionView, ytdNote } from '@/lib/mis/section-views';
import { isSectionKey, isViewOf, viewsParam, DEFAULT_VIEWS, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { monthLabel } from './format';
import { SectionPanel } from './dashboard/SectionPanel';

/**
 * Expand (owner, 2 Dec 2026): one section of the MIS dashboard in a tab of its own, at full width,
 * so it can be read, printed or kept beside the dashboard. The address names the client, the month,
 * the section and the view (`?book=&month=&section=&view=`), so the link can be shared with anyone
 * who may read that MIS. The figures are the month's current draft, the same as the dashboard.
 *
 * Changing the view here changes it in the address and in the viewer's saved choice, so the
 * dashboard and the exports follow. PDF and Excel download the month's published version (the
 * export files are built only from a published version); Print prints this page.
 */

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function MisViewPage() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { views, setView } = useMisViews();
  const bookId = params.get('book');
  const month = MONTH_RE.test(params.get('month') ?? '') ? (params.get('month') as string) : null;
  const sectionParam = params.get('section');
  const section: MisSectionKey = isSectionKey(sectionParam) ? sectionParam : 'org';
  const viewParam = params.get('view');
  const view = (isViewOf(section, viewParam) ? viewParam : views[section]) as MisViews[typeof section];
  const draft = useDraftMonth(bookId && month ? bookId : null, month ?? '2000-01');

  if (!bookId || !month) return <EmptyState className="m-6" title="This link is missing the client or the month. Open the MIS page and use Expand again." />;
  if (draft.isLoading) return <div className="p-4 md:p-6" />;
  if (draft.isError || !draft.data) return <EmptyState className="m-6" title="This MIS could not be opened. You may not have access to it." />;

  const snap = draft.data.snapshot;
  const onView = (v: string) => {
    setView(section, v as never);
    const next = new URLSearchParams(params.toString());
    next.set('view', v);
    router.replace(`${pathname}?${next.toString()}`);
  };
  const versionId = draft.data.publishedVersionId;
  const exportViews = viewsParam({ ...DEFAULT_VIEWS, ...views, [section]: view } as MisViews);
  const href = (kind: 'pdf' | 'report') => `/api/mis/books/${bookId}/export?kind=${kind}&version=${versionId}&views=${encodeURIComponent(exportViews)}`;
  const missing = ytdNote(snap.ytd);

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6 print:p-0">
      <header className="flex flex-wrap items-end gap-3 border-b border-line pb-3">
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold text-ink">{snap.orgName}</h1>
          <p className="text-[13px] text-ink-muted">
            {monthLabel(snap.month)}
            {snap.ytd ? ` · YTD ${monthLabel(snap.ytd.from)} to ${monthLabel(snap.ytd.to)}` : ''} · Amounts in ₹, exact
            {draft.data.publishedVersionId ? '' : ' · Draft'}
          </p>
          {missing && snap.ytd ? <p className="text-[12.5px] font-medium text-warning">{missing}</p> : null}
        </div>
        <div className="ml-auto flex flex-wrap gap-2 print:hidden">
          {versionId ? (
            <>
              <Button asChild variant="quiet" size="sm">
                <a href={href('pdf')}>PDF</a>
              </Button>
              <Button asChild variant="quiet" size="sm">
                <a href={href('report')}>Excel</a>
              </Button>
            </>
          ) : (
            <span className="self-center text-[12.5px] text-ink-muted">Export the month on the MIS page to download PDF or Excel.</span>
          )}
          <Button variant="quiet" size="sm" onClick={() => window.print()}>
            Print
          </Button>
        </div>
      </header>
      {draft.data.uploads.tb ? (
        <SectionPanel model={sectionView(snap, section, view)} section={section} view={view} onView={onView} large />
      ) : (
        <EmptyState title={`No trial balance applied for ${monthLabel(month)} yet.`} />
      )}
    </div>
  );
}
