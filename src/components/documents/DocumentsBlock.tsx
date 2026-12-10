'use client';

import { useState, type ReactNode } from 'react';
import { Download, ExternalLink, Loader2 } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { FileBadge } from '@/components/ui/file-badge';
import { SkeletonRows } from '@/components/ui/empty-state';
import { downloadFile, openFile } from '@/lib/open-file';
import { cn } from '@/lib/utils';

/**
 * DOCUMENTS — the one block that lists the files of a record (a registration, a filing's proof,
 * a board meeting's papers) on every portal. Each row has the file type, the name, the date
 * (dd-MMM-yyyy, India time), a Download button and an Open in new tab button; "Download all"
 * shows when there is more than one file. Every button goes through `downloadFile` / `openFile`,
 * so the app tab never moves and a failure is a toast.
 *
 * `variant="card"` is the standard section card (DashSection); `variant="plain"` is the bare
 * list, for a dialog or a card that already has its own head.
 */

export interface DocumentsBlockItem {
  id: string;
  name: string;
  /** ISO date or time the file was added. */
  date?: string | null;
  /** A short muted line after the date ("Certificate", "From the client", "Earlier version"). */
  meta?: string | null;
  /** Same-origin route that sends the file as an attachment (or a storage redirect that does). */
  downloadUrl: string;
  /** Route that shows the file inline; the row hides Open when there is none. */
  openUrl?: string | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** dd-MMM-yyyy in India time (05-Nov-2026); a plain YYYY-MM-DD day is read as written. */
export function documentDate(value: string | null | undefined): string {
  if (!value) return '';
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (day) return `${day[3]}-${MONTHS[Number(day[2]) - 1] ?? ''}-${day[1]}`;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' })
    .formatToParts(at)
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.day}-${MONTHS[Number(parts.month) - 1] ?? ''}-${parts.year}`;
}

/** One file after another, so the browser does not merge or block them. */
async function downloadEach(items: readonly DocumentsBlockItem[]): Promise<void> {
  for (const item of items) await downloadFile(item.downloadUrl, item.name);
}

function DocumentRow({ item }: { item: DocumentsBlockItem }) {
  const [busy, setBusy] = useState(false);
  const date = documentDate(item.date);
  const sub = [date, item.meta].filter(Boolean).join(' · ');
  return (
    <li className="flex min-w-0 items-center gap-3 border-t border-line-soft px-4 py-2.5 first:border-t-0 md:px-5">
      <FileBadge name={item.name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-ink" title={item.name}>
          {item.name}
        </span>
        {sub ? <span className="block truncate text-[12px] text-ink-muted">{sub}</span> : null}
      </span>
      {item.openUrl ? (
        <Button
          size="iconSm"
          variant="quiet"
          title="Open in new tab"
          aria-label={`Open ${item.name} in a new tab`}
          onClick={() => void openFile(item.openUrl!)}
        >
          <ExternalLink aria-hidden />
        </Button>
      ) : null}
      <Button
        size="iconSm"
        variant="quiet"
        title="Download"
        aria-label={`Download ${item.name}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await downloadFile(item.downloadUrl, item.name);
          setBusy(false);
        }}
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
      </Button>
    </li>
  );
}

export interface DocumentsBlockProps {
  items: readonly DocumentsBlockItem[];
  title?: string;
  loading?: boolean;
  /** A readable load error; shown in place of the list. */
  error?: string | null;
  /** One ZIP of every file, for "Download all". Without it the files download one by one. */
  zipUrl?: string | null;
  /** Text when there are no files. */
  empty?: string;
  variant?: 'card' | 'plain';
  /** Extra buttons in the head, before "Download all" (card variant). */
  right?: ReactNode;
  className?: string;
}

export function DocumentsBlock({
  items,
  title = 'Documents',
  loading = false,
  error = null,
  zipUrl = null,
  empty = 'No documents yet',
  variant = 'card',
  right,
  className,
}: DocumentsBlockProps) {
  const [zipping, setZipping] = useState(false);
  const downloadAll =
    items.length > 1 ? (
      <Button
        size="sm"
        variant="secondary"
        disabled={zipping}
        onClick={async () => {
          setZipping(true);
          if (zipUrl) await downloadFile(zipUrl);
          else await downloadEach(items);
          setZipping(false);
        }}
      >
        {zipping ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
        Download all
      </Button>
    ) : null;

  const body = loading ? (
    <div className="px-4 py-3 md:px-5" aria-busy="true" aria-label={`Loading ${title.toLowerCase()}`}>
      <SkeletonRows rows={2} />
    </div>
  ) : error ? (
    <p role="alert" className="px-4 py-3 text-[13px] text-danger md:px-5">
      {error}
    </p>
  ) : items.length === 0 ? (
    <p className="px-4 py-3 text-[13px] text-ink-faint md:px-5">{empty}</p>
  ) : (
    <ul className="m-0 list-none p-0" aria-label={title}>
      {items.map((item) => (
        <DocumentRow key={item.id} item={item} />
      ))}
    </ul>
  );

  if (variant === 'plain') {
    return (
      <div className={cn('min-w-0', className)}>
        {body}
        {downloadAll ? <div className="flex justify-end border-t border-line-soft px-4 py-2.5 md:px-5">{downloadAll}</div> : null}
      </div>
    );
  }
  return (
    <DashSection
      title={title}
      meta={items.length ? String(items.length) : undefined}
      right={
        right || downloadAll ? (
          <>
            {right}
            {downloadAll}
          </>
        ) : undefined
      }
      flush
      className={className}
    >
      {body}
    </DashSection>
  );
}
