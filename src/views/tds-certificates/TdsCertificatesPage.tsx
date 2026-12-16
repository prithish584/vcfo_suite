'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CloudDownload, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterSelect } from '@/components/ui/native-select';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { useTdsBoard, useTdsClients, useTdsShares } from '@/hooks/use-tds-certificates';
import { fyOf, normalizeFy, QUARTERS, recentFys } from '@/lib/tds-certificates/match';
import type { TdsPeriod } from '@/lib/tds-certificates/wire';
import { CARD, type TdsTab } from './shared';
import { DashboardTab } from './DashboardTab';
import { UploadsTab } from './UploadsTab';
import { RecipientsTab } from './RecipientsTab';
import { ApprovalsTab, SentTab } from './SharesTabs';
import { PullDialog, UploadDialog } from './UploadDialogs';

/**
 * TDS certificates (docs/specs/tds-certificates/PLAN.md): Form 16 and Form 16A from the TRACES zip,
 * matched to each deductee by PAN and emailed after a manager's approval. One client, one form and
 * one period at a time, like the MIS page; the client, form, year, quarter and tab live in the
 * address (`?client=&form=&fy=&quarter=&tab=`) so a link, and the approvers' bell, open the same view.
 */
const TAB_KEYS: TdsTab[] = ['dashboard', 'uploads', 'recipients', 'approvals', 'sent'];

/** The quarter that most recently ended, the one whose 16A is usually being shared. */
function lastQuarter(date = new Date()): string {
  const m = date.getMonth(); // 0 = Jan
  if (m >= 3 && m <= 5) return 'Q4';
  if (m >= 6 && m <= 8) return 'Q1';
  if (m >= 9 && m <= 11) return 'Q2';
  return 'Q3';
}

export function TdsCertificatesPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const clients = useTdsClients();
  const list = clients.data ?? [];
  const client = list.find((c) => c.id === params.get('client'))?.id ?? list[0]?.id ?? null;
  const form = params.get('form') === '16' ? '16' : '16A';
  const quarter = form === '16' ? '' : ((QUARTERS as readonly string[]).includes(params.get('quarter') ?? '') ? (params.get('quarter') as string) : lastQuarter());
  // Form 16 is for the year just ended; 16A for the year of the quarter picked.
  const defaultFy = form === '16' || quarter === 'Q4' ? recentFys(2)[1]! : fyOf();
  const fy = normalizeFy(params.get('fy')) ?? defaultFy;
  const period: TdsPeriod = { form, fy, quarter };
  const tab = (TAB_KEYS.find((k) => k === params.get('tab')) ?? 'dashboard') as TdsTab;

  const board = useTdsBoard(client, period);
  const shares = useTdsShares(client);
  const [uploading, setUploading] = useState(false);
  const [pulling, setPulling] = useState(false);

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    router.replace(`${pathname}?${next.toString()}`);
  };

  if (clients.isLoading) return <div className="p-4 md:p-6" />;
  if (!list.length) return <EmptyState tone="notice" title="No clients are assigned to you." />;

  const awaiting = shares.data?.shares.filter((s) => s.status === 'awaiting').length ?? 0;
  const failed = shares.data?.shares.filter((s) => s.status === 'failed').length ?? 0;
  const items = [
    { key: 'dashboard', label: 'Dashboard' },
    { key: 'uploads', label: 'Uploads', count: board.data?.staged.length || undefined },
    { key: 'recipients', label: 'Recipients', count: board.data?.recipients.length || undefined },
    { key: 'approvals', label: 'Approvals', count: awaiting || undefined },
    { key: 'sent', label: 'Sent log', count: failed ? `${failed} failed` : undefined },
  ];

  return (
    <div className="flex flex-col gap-3">
      <header className={`${CARD} flex flex-col`}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3">
          <h1 className="sr-only">TDS certificates</h1>
          <p className="text-[17px] font-semibold text-ink">TDS certificates</p>
          <p className="text-[13px] text-ink-2">
            {board.data ? `${board.data.companyName} · ${board.data.formName} · ${board.data.periodLabel}` : 'Form 16 and Form 16A, emailed to each deductee after a manager approves'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-4 py-2">
          <FilterSelect aria-label="Client" value={client ?? ''} onChange={(e) => go({ client: e.target.value })} options={list.map((c) => ({ value: c.id, label: c.name }))} />
          <FilterSelect
            aria-label="Form"
            value={form}
            onChange={(e) => go({ form: e.target.value })}
            options={[
              { value: '16A', label: 'Form 16A (non-salary)' },
              { value: '16', label: 'Form 16 (salary)' },
            ]}
          />
          <FilterSelect aria-label="Financial year" value={fy} onChange={(e) => go({ fy: e.target.value })} options={recentFys(5).map((y) => ({ value: y, label: `FY ${y}` }))} />
          {form === '16A' ? (
            <FilterSelect aria-label="Quarter" value={quarter} onChange={(e) => go({ quarter: e.target.value })} options={QUARTERS.map((q) => ({ value: q, label: q }))} />
          ) : null}
          <span className="ml-auto flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPulling(true)} disabled={!client}>
              <CloudDownload className="h-4 w-4" /> Pull from SharePoint
            </Button>
            <Button size="sm" onClick={() => setUploading(true)} disabled={!client}>
              <Upload className="h-4 w-4" /> Upload zip
            </Button>
          </span>
        </div>
      </header>

      <SpectrumTabs label="TDS certificates" variant="underline" items={items} value={tab} onChange={(k) => go({ tab: k })} />

      {client ? <TabBody tab={tab} client={client} period={period} onTab={(t) => go({ tab: t })} /> : null}

      {client ? (
        <>
          <UploadDialog
            open={uploading}
            onOpenChange={setUploading}
            client={client}
            period={period}
            sharepointWriteOn={board.data?.sharepointWriteOn ?? false}
            onStaged={() => go({ tab: 'uploads' })}
          />
          <PullDialog open={pulling} onOpenChange={setPulling} client={client} period={period} onStaged={() => go({ tab: 'uploads' })} />
        </>
      ) : null}
    </div>
  );
}

function TabBody({ tab, client, period, onTab }: { tab: TdsTab; client: string; period: TdsPeriod; onTab: (t: TdsTab) => void }) {
  switch (tab) {
    case 'uploads':
      return <UploadsTab client={client} period={period} />;
    case 'recipients':
      return <RecipientsTab client={client} period={period} />;
    case 'approvals':
      return <ApprovalsTab client={client} />;
    case 'sent':
      return <SentTab client={client} />;
    default:
      return <DashboardTab client={client} period={period} onTab={onTab} />;
  }
}
