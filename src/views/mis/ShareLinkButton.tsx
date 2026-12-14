'use client';

import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useDraftMonth, useShareLink } from '@/hooks/use-mis';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel } from './format';

/**
 * "Share link" in the MIS header (owner, 2 Dec 2026): a link to the month's published MIS that the
 * user passes on to their own seniors. Anyone with the link can open it, change the chart views and
 * download the PDF or Excel; nothing else. One link per month: "New link" replaces it (the old one
 * stops working) and "Stop link" ends it. The dialog shows how often it was opened.
 */

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function ShareLinkButton({ bookId, month }: { bookId: string; month: string }) {
  const [open, setOpen] = useState(false);
  const draft = useDraftMonth(bookId, month);
  // A month under the close is shared as it stands, so it needs no Update first (owner, 7 Dec 2026).
  const published = Boolean(draft.data?.publishedVersionId || draft.data?.close);
  // Why Share link is off once the month has loaded: nothing is exported yet. The reason moves to
  // Export in the same header.
  const blocker = firstBlocker([{ when: draft.data && !published, reason: 'Export the month first', to: 'mis-export' }]);
  const { link, create, revoke } = useShareLink(bookId, month, open);
  const current = link.data?.link ?? null;
  const url = current ? `${typeof window === 'undefined' ? '' : window.location.origin}/mis/s/${current.token}` : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toastSuccess('Link copied', 'Send it to your seniors. Anyone with the link can view and download this month.');
    } catch {
      toastError('Could not copy', 'Select the link and copy it.');
    }
  };
  const make = () => create.mutate(undefined, { onError: (e) => toastError('Could not make the link', e.message) });
  const stop = () => revoke.mutate(undefined, { onSuccess: () => toastSuccess('Link stopped', 'The link no longer opens.'), onError: (e) => toastError('Could not stop the link', e.message) });

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => setOpen(true)}
        disabled={Boolean(blocker) || !published}
        title={published ? 'Share this month with your seniors' : undefined}
        aria-describedby={blocker ? 'mis-share-why' : undefined}
      >
        <Link2 size={14} strokeWidth={1.8} aria-hidden /> Share link
      </Button>
      <SubmitBlockNote id="mis-share-why" blocker={blocker} />
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={`Share ${monthLabel(month)}`}
        sub="Read-only link; no per-person salaries."
      >
        <div className="flex flex-col gap-3 text-[13px]">
          {link.isLoading ? null : current ? (
            <>
              <div className="flex gap-2">
                <input
                  readOnly
                  aria-label="Share link"
                  value={url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-control-md min-w-0 flex-1 rounded-md border-1.5 border-line-strong bg-surface-sunken px-2.5 font-mono text-[12.5px] text-ink"
                />
                <Button size="sm" onClick={copy}>
                  Copy
                </Button>
              </div>
              <p className="text-ink-muted">
                Opened {current.viewCount} time{current.viewCount === 1 ? '' : 's'}
                {current.lastViewedAt ? `, last on ${DATE.format(new Date(current.lastViewedAt))}` : ''}
                {current.expiresAt ? ` · works until ${DATE.format(new Date(current.expiresAt))}` : ''}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={make} disabled={create.isPending}>
                  New link
                </Button>
                <Button size="sm" variant="quiet" onClick={stop} disabled={revoke.isPending}>
                  Stop link
                </Button>
              </div>
              <p className="text-[12px] text-ink-muted">New link replaces this one; the old link stops working.</p>
            </>
          ) : (
            <div className="flex flex-col items-start gap-2">
              <p className="text-ink-2">This month has no share link yet.</p>
              <Button size="sm" onClick={make} disabled={create.isPending}>
                {create.isPending ? 'Making…' : 'Make share link'}
              </Button>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
