'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { tdsSendErrorText, useTdsDecideShares, useTdsRetryShare, useTdsShares } from '@/hooks/use-tds-certificates';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import type { TdsShareDto } from '@/lib/tds-certificates/wire';
import { CARD, ROW_BTN, SHARE_STATUS, TD, TH, when } from './shared';

/**
 * Approvals: emails asked for and waiting. A manager or admin approves (each goes from their own
 * Outlook with the certificate attached) or rejects; others see the list and who asked.
 */
export function ApprovalsTab({ client }: { client: string }) {
  const shares = useTdsShares(client);
  const decide = useTdsDecideShares(client);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  if (shares.isLoading) return <div className={`${CARD} h-40`} />;
  if (shares.error) return <EmptyState tone="notice" title={(shares.error as Error).message} />;
  const may = shares.data!.mayApprove;
  const waiting = shares.data!.shares.filter((s) => s.status === 'awaiting');
  const run = (ids: string[], decision: 'approve' | 'reject') =>
    decide.mutate(
      { ids, decision },
      {
        onSuccess: (r) => {
          setPicked(new Set());
          toastSuccess(decision === 'approve' ? `${r.count} email${r.count === 1 ? '' : 's'} approved` : `${r.count} rejected`, decision === 'approve' ? 'Sending from your Outlook now. Watch the Sent log.' : undefined);
        },
        onError: (e) => toastError('Could not do that', (e as Error).message),
      },
    );
  if (!waiting.length) return <EmptyState title="Nothing waits for approval." />;
  const chosen = [...picked].filter((id) => waiting.some((w) => w.id === id));
  return (
    <div className={CARD}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <p className="text-[13px] text-ink-2">
          {may ? 'Approved emails go from your Outlook, with the certificate attached.' : 'A manager or admin approves these. Each goes from their Outlook.'}
        </p>
        {may ? (
          <span className="ml-auto flex flex-wrap justify-end gap-2">
            {chosen.length ? (
              <>
                <Button size="sm" variant="quiet" disabled={decide.isPending} onClick={() => run(chosen, 'reject')}>
                  Reject {chosen.length}
                </Button>
                <Button size="sm" variant="secondary" disabled={decide.isPending} onClick={() => run(chosen, 'approve')}>
                  Approve {chosen.length} picked
                </Button>
              </>
            ) : null}
            <Button size="sm" disabled={decide.isPending} onClick={() => run(waiting.map((w) => w.id), 'approve')}>
              Approve all ({waiting.length})
            </Button>
          </span>
        ) : null}
      </div>
      <ShareTable
        rows={waiting}
        pick={may ? { picked, onPick: (id, on) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; }) } : undefined}
        action={
          may
            ? (s) => (
                <span className="whitespace-nowrap">
                  <Button variant="quiet" className={ROW_BTN} disabled={decide.isPending} onClick={() => run([s.id], 'reject')}>
                    Reject
                  </Button>
                  <Button variant="outline" className={ROW_BTN} disabled={decide.isPending} onClick={() => run([s.id], 'approve')}>
                    Approve
                  </Button>
                </span>
              )
            : undefined
        }
      />
    </div>
  );
}

/** Sent log: every certificate email of the client, newest first, with Retry on a failed one. */
export function SentTab({ client }: { client: string }) {
  const shares = useTdsShares(client);
  const retry = useTdsRetryShare(client);
  if (shares.isLoading) return <div className={`${CARD} h-40`} />;
  if (shares.error) return <EmptyState tone="notice" title={(shares.error as Error).message} />;
  const may = shares.data!.mayApprove;
  const rows = shares.data!.shares.filter((s) => s.status !== 'awaiting');
  if (!rows.length) return <EmptyState title="No certificate has been emailed yet." />;
  return (
    <div className={CARD}>
      <ShareTable
        rows={rows}
        log
        action={(s) =>
          may && s.status === 'failed' ? (
            <Button
              variant="outline"
              className={ROW_BTN}
              disabled={retry.isPending}
              onClick={() => retry.mutate(s.id, { onSuccess: () => toastSuccess('Sending again from your Outlook'), onError: (e) => toastError('Could not retry', (e as Error).message) })}
            >
              Retry
            </Button>
          ) : null
        }
      />
    </div>
  );
}

function ShareTable({
  rows,
  log,
  pick,
  action,
}: {
  rows: TdsShareDto[];
  log?: boolean;
  pick?: { picked: Set<string>; onPick: (id: string, on: boolean) => void };
  action?: (s: TdsShareDto) => React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {pick ? <th className={`${TH} w-8`} /> : null}
            <th className={TH}>Certificate</th>
            <th className={TH}>Period</th>
            <th className={TH}>To</th>
            <th className={TH}>Asked by</th>
            {log ? <th className={TH}>Status</th> : null}
            {log ? <th className={TH}>From</th> : null}
            <th className={TH} />
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const st = SHARE_STATUS[s.status];
            return (
              <tr key={s.id}>
                {pick ? (
                  <td className={TD}>
                    <Checkbox aria-label={`Pick ${s.fileName}`} checked={pick.picked.has(s.id)} onCheckedChange={(v) => pick.onPick(s.id, v === true)} />
                  </td>
                ) : null}
                <td className={`${TD} max-w-[260px] truncate`} title={s.fileName}>
                  {s.fileName}
                </td>
                <td className={`${TD} whitespace-nowrap`}>{s.period}</td>
                <td className={TD}>
                  {s.recipientName}
                  <div className="text-[12px] text-ink-muted">{s.toEmail}</div>
                </td>
                <td className={TD}>
                  {s.requestedByName ?? ''}
                  <div className="text-[12px] text-ink-muted">
                    {when(s.requestedAt)}
                    {s.mode === 'bulk' ? ' · bulk' : ''}
                  </div>
                </td>
                {log ? (
                  <td className={TD}>
                    <span className={`whitespace-nowrap ${st.cls}`}>
                      {st.icon} {st.label}
                    </span>
                    {s.status === 'failed' || s.status === 'rejected' ? <div className="text-[12px] text-ink-muted">{tdsSendErrorText(s.error)}</div> : null}
                    {s.decidedByName ? <div className="text-[12px] text-ink-muted">by {s.decidedByName}</div> : null}
                  </td>
                ) : null}
                {log ? (
                  <td className={TD}>
                    {s.sentFrom ?? ''}
                    <div className="text-[12px] text-ink-muted">{when(s.sentAt)}</div>
                  </td>
                ) : null}
                <td className={`${TD} text-right`}>{action?.(s)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
