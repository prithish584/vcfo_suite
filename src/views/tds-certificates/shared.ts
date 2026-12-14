import type { TdsShareStatusWire } from '@/lib/tds-certificates/wire';

/** Table classes, as the receivables tables (src/views/receivables/manager/people/shared.ts). */
export const TH = 'whitespace-nowrap border-b border-line bg-surface-sunken px-3 py-2 text-left text-[11.5px] font-semibold uppercase tracking-[.04em] text-ink-muted';
export const TD = 'h-10 border-t border-line-soft px-3 py-1 align-middle text-[13px]';
export const ROW_BTN = '!h-7 !px-2.5 !text-[12.5px] [&_svg]:!size-3.5';
export const CARD = 'rounded-lg border border-line bg-surface-raised';

/** The email states, as the receivables email log draws them. */
export const SHARE_STATUS: Record<TdsShareStatusWire, { icon: string; label: string; cls: string }> = {
  awaiting: { icon: '⏳', label: 'Awaiting approval', cls: 'text-warning' },
  sending: { icon: '…', label: 'Sending', cls: 'text-info' },
  sent: { icon: '✓', label: 'Sent', cls: 'text-positive' },
  failed: { icon: '✗', label: 'Failed', cls: 'text-danger' },
  rejected: { icon: '–', label: 'Rejected', cls: 'text-ink-muted' },
};

export function when(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function kb(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export type TdsTab = 'dashboard' | 'uploads' | 'recipients' | 'approvals' | 'sent';
