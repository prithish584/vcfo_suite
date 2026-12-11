'use client';

import Link from 'next/link';
import { DashSection } from '@/components/dash/DashSection';
import { EmptyState } from '@/components/ui/empty-state';
import { useMyDay } from '@/hooks/use-my-day';
import { MY_DAY_LABEL, type MyDayKind } from '@/lib/my-day/rank';
import { StatusBox, type StatusBoxState } from '@/components/ui/status-box';

/** The status box at the start of a row: red when overdue, amber when due today, grey otherwise. */
function boxState(kind: MyDayKind): StatusBoxState {
  if (kind === 'overdue') return 'overdue';
  if (kind === 'due_today') return 'soon';
  return 'todo';
}

/**
 * "My day" (IDEAS-PLAN section F): the top of the caller's ranked plan from GET /api/my-day, one
 * card for every staff role. The ranking and the links come from the server, so this card, the
 * morning email and Ask VCFO's "plan my day" agree.
 */
export function MyDayCard({ limit = 8, className }: { limit?: number; className?: string }) {
  const { data, isLoading, isError } = useMyDay(limit);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const overdue = data?.counts.overdue ?? 0;
  const meta = data ? `${total} item${total === 1 ? '' : 's'}${overdue ? ` · ${overdue} overdue` : ''}` : undefined;

  return (
    <DashSection title="My day" meta={meta} flush loading={isLoading} className={className}>
      {isError ? (
        <div className="p-4 md:px-5">
          <EmptyState title="Your plan could not load. Refresh to try again." />
        </div>
      ) : items.length === 0 ? (
        <div className="p-4 md:px-5">
          <EmptyState title="Nothing urgent today" />
        </div>
      ) : (
        <ol className="divide-y divide-line-soft">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                title={MY_DAY_LABEL[item.kind]}
                className="flex min-w-0 items-center gap-2.5 px-4 py-2 transition-colors hover:bg-hover"
              >
                <StatusBox state={boxState(item.kind)} label={MY_DAY_LABEL[item.kind]} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] text-ink">{item.title}</span>
                  <span className="truncate text-[11.5px] text-ink-muted">
                    {item.companyName}
                    {item.detail ? ` · ${item.detail}` : ''}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </DashSection>
  );
}
