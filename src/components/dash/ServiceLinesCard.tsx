'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { SERVICE_LINE_ICON, compliancesBasePath } from '@/components/shell/compliance-nav';
import { useMyAccess } from '@/hooks/use-my-access';
import { serviceLineHref, summariseServiceLines, type ServiceLineSummary } from '@/lib/compliance/service-lines';
import { cn } from '@/lib/utils';
import { useRegister } from '@/views/compliances/use-register';

/**
 * SERVICE LINES — the firm's compliance work by service line on the staff homes (CEO request,
 * Dec 2026): GST, Corporate tax, TDS and TCS, ROC / MCA, Payroll and labour, FEMA and RBI.
 *
 * Each tile counts the register periods of that line that the caller may see (this financial year
 * and the last one, from `useRegister`), with the overdue and due-soon periods called out, and
 * opens the Obligations page narrowed to that line. The card hides itself for someone whose access
 * does not include the Compliances module, so it can sit on any home or in a widget catalog.
 */
export function ServiceLinesCard({ role, base }: { role: string | undefined; base: string }) {
  const access = useMyAccess();
  const now = useMemo(() => new Date(), []);
  const register = useRegister(now);
  const summaries = useMemo(() => summariseServiceLines(register.rows, now), [register.rows, now]);
  if (!access.canOpen('compliances')) return null;

  const root = `${compliancesBasePath(role, base)}/compliances`;
  const overdue = summaries.reduce((n, s) => n + s.overdue, 0);

  return (
    <DashSection
      title="Service lines"
      meta={register.isPending ? undefined : overdue > 0 ? `${overdue} overdue` : 'Nothing overdue'}
      href={`${root}/obligations`}
      hrefLabel="All compliances"
      loading={register.isPending}
    >
      {register.isError ? (
        <p className="py-4 text-center text-[13px] text-ink-muted">Could not load the register. Try again in a moment.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Service lines">
          {summaries.map((s) => (
            <li key={s.line.id}>
              <ServiceLineTile summary={s} href={serviceLineHref(root, s.line.id)} />
            </li>
          ))}
        </ul>
      )}
    </DashSection>
  );
}

function ServiceLineTile({ summary: s, href }: { summary: ServiceLineSummary; href: string }) {
  const Icon = SERVICE_LINE_ICON[s.line.id];
  const open = s.total - s.filed;
  return (
    <Link
      href={href}
      data-service-line={s.line.id}
      className="flex h-full flex-col gap-2 rounded-md border border-line-soft p-3 transition-colors hover:border-line hover:bg-surface-sunken"
    >
      <span className="flex items-center gap-2">
        <Icon aria-hidden className="h-4 w-4 flex-none text-ink-muted" strokeWidth={1.75} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{s.line.label}</span>
        <b className="text-[18px] font-medium tabular-nums leading-none">{open}</b>
      </span>
      <span className="text-[12px] text-ink-muted">
        {s.compliances} {s.compliances === 1 ? 'compliance' : 'compliances'} · {s.clients} {s.clients === 1 ? 'client' : 'clients'} · {open} open
      </span>
      <span className="flex flex-wrap gap-1.5 text-[12px]">
        <Count value={s.overdue} label="overdue" tone="text-danger" />
        <Count value={s.dueSoon} label="due soon" tone="text-warning" />
        <Count value={s.filed} label="filed" tone="text-positive" />
      </span>
    </Link>
  );
}

function Count({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <span className={cn('rounded-mark bg-surface-sunken px-1.5 py-0.5 tabular-nums', value > 0 ? tone : 'text-ink-muted')}>
      {value} {label}
    </span>
  );
}
