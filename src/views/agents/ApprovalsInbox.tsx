'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { DashSection } from '@/components/dash/DashSection';
import { buttonVariants } from '@/components/ui/button-variants';
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state';
import { Tag } from '@/components/ui/spectrum-chip';
import { useApprovalsInbox } from '@/hooks/use-approvals-inbox';
import { APPROVAL_KIND_LABEL, beforeFillApprovals, mergeApprovals, readSavedBeforeFill, type ApprovalItem, type BeforeFillRun } from '@/lib/approvals';
import { findSubAgent } from '@/lib/assist-agents/catalog';
import { assistStepPath } from '@/lib/assist-agents/step-link';

/**
 * WAITING FOR YOU — the one approval inbox on the control room page (Phase 4 item 4): Ask review
 * cards, step approvals, OTP requests and certifier checks from `GET /api/approvals`, and the
 * "Before I fill" lists this browser saved. Calm by design: one neutral tag for the kind, the client
 * and the times in muted text, and one Open button. Colour appears only for a request that lapses
 * within the hour.
 */

const SOON_MS = 60 * 60_000;

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function InboxRow({ item, now }: { item: ApprovalItem; now: number }) {
  const soon = item.due ? new Date(item.due).getTime() - now < SOON_MS : false;
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line-soft px-4 py-3 first:border-t-0 md:px-5">
      <span className="flex-none">
        <Tag className="min-w-[112px] justify-center">{APPROVAL_KIND_LABEL[item.kind]}</Tag>
      </span>
      <span className="min-w-0 flex-1 basis-[260px]">
        <span className="block truncate text-[14px] text-ink">{item.title}</span>
        <span className="mt-0.5 block truncate text-[12.5px] text-ink-muted">
          {[item.client, `waiting since ${when(item.since)}`].filter(Boolean).join(' · ')}
          {item.due ? (
            <>
              {' · '}
              <span className={soon ? 'text-warning' : undefined}>lapses {when(item.due)}</span>
            </>
          ) : null}
          {item.actor.you ? null : ` · for ${item.actor.label.charAt(0).toLowerCase()}${item.actor.label.slice(1)}`}
        </span>
      </span>
      {item.href ? (
        <Link href={item.href} className={buttonVariants({ size: 'sm', variant: item.actor.you ? 'soft' : 'outline' })}>
          Open
          <span className="sr-only"> {item.title}</span>
        </Link>
      ) : null}
    </li>
  );
}

/** The list itself, for any page that already holds the items. */
export function ApprovalsInboxList({ items, loading, error, now = Date.now() }: { items: readonly ApprovalItem[]; loading?: boolean; error?: boolean; now?: number }) {
  return (
    <DashSection id="waiting-for-you" title="Waiting for you" meta={loading ? undefined : items.length} flush>
      {loading ? (
        <SkeletonRows rows={3} />
      ) : error ? (
        <p role="alert" className="m-4 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
          Could not load what is waiting for you. Refresh the page.
        </p>
      ) : items.length === 0 ? (
        <div className="p-4">
          <EmptyState
            title="Nothing is waiting for you"
            action={<span className="max-w-[460px] text-[13px]">Review cards, step approvals, OTP requests and certifier checks show here when they need you.</span>}
          />
        </div>
      ) : (
        <ul aria-label="Waiting for you">
          {items.map((item) => (
            <InboxRow key={item.id} item={item} now={now} />
          ))}
        </ul>
      )}
    </DashSection>
  );
}

/**
 * The card with its data: the server's inbox plus this browser's saved "Before I fill" lists.
 * `runs` are the control room's runs, so a list whose task has run since it was saved drops out.
 */
export function ApprovalsInbox({ runs }: { runs: readonly BeforeFillRun[] }) {
  const { user, engagements } = useApp();
  const query = useApprovalsInbox();
  const [saved, setSaved] = useState<ReturnType<typeof readSavedBeforeFill>>([]);
  useEffect(() => setSaved(readSavedBeforeFill(storage())), []);

  const items = useMemo(() => {
    const role = user?.role;
    const lists = role
      ? beforeFillApprovals(saved, {
          engagements,
          runs,
          now: new Date(),
          cardHref: (e, taskId) => assistStepPath(role, { slug: e.slug, id: e.id }, findSubAgent(taskId)?.stepId ?? null),
        })
      : [];
    return mergeApprovals(query.data ?? [], lists);
  }, [query.data, saved, engagements, runs, user?.role]);

  return <ApprovalsInboxList items={items} loading={query.isLoading} error={query.isError} />;
}
