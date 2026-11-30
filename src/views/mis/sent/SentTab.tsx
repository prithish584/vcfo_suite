'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Chip } from '@/components/ui/spectrum-chip';
import { useMisSends, useMisVersions } from '@/hooks/use-mis';
import type { EmailRecipient } from '@/lib/mis/model';
import type { SendDto } from '@/lib/mis/wire';
import { SendDialog } from '../send/SendDialog';

/**
 * The Sent tab (wireframe tabs): every MIS email of the book, newest first, with who got it and
 * how it ended. "Send again" opens the compose dialog with the same people for this month's
 * latest version.
 */

const names = (list: EmailRecipient[]) => list.map((r) => r.name || r.email).join(', ');
const STATUS = { sent: { tone: 'ok', label: 'Sent' }, failed: { tone: 'bad', label: 'Failed' }, sending: { tone: 'prog', label: 'Sending' } } as const;

export function SentTab({ bookId, month }: { bookId: string; month: string }) {
  const sends = useMisSends(bookId);
  const versions = useMisVersions(bookId, month);
  const latest = versions.data?.[0];
  const [again, setAgain] = useState<SendDto | null>(null);
  const list = sends.data?.sends ?? [];
  if (sends.isLoading) return null;
  if (!list.length) return <EmptyState title="No MIS email sent yet. Publish the month (Update), then Send email." />;
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y divide-line-soft rounded-lg border border-line bg-surface-raised">
        {list.map((s) => (
          <li key={s.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5 text-[13px]">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-ink">{s.subject}</p>
              <p className="text-ink-muted">
                To {names(s.toList)}
                {s.ccList.length ? ` · Cc ${names(s.ccList)}` : ''}
                {s.bccList.length ? ` · Bcc ${s.bccList.length}` : ''}
              </p>
              {s.error ? <p className="text-danger">{s.error}</p> : null}
            </div>
            <span className="text-ink-muted">{new Date(s.sentAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            <Chip tone={STATUS[s.status].tone} raw>
              {STATUS[s.status].label}
            </Chip>
            {latest ? (
              <Button size="sm" variant="quiet" onClick={() => setAgain(s)}>
                Send again
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {latest ? (
        <SendDialog bookId={bookId} month={month} versionId={latest.id} seq={latest.seq} open={Boolean(again)} onOpenChange={(o) => (o ? null : setAgain(null))} preset={again ? { to: again.toList, cc: again.ccList, bcc: again.bccList } : null} />
      ) : null}
    </div>
  );
}
