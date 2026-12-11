import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The official portal behind each company identifier the client sees (owner rule P23: show the source). */
const PORTAL = {
  CIN: { url: 'https://www.mca.gov.in/', name: 'MCA' },
  PAN: { url: 'https://www.incometax.gov.in/', name: 'Income tax' },
} as const;

/**
 * A small arrow that opens the official portal for a CIN or PAN in a new tab. It is a plain link,
 * so never place it inside a button. (The staff `IdPortalLink` pulls in staff-only code.)
 */
export function OfficialPortalLink({ kind, className }: { kind: keyof typeof PORTAL; className?: string }) {
  const p = PORTAL[kind];
  const label = `Official portal · ${p.name}`;
  return (
    <a
      href={p.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className={cn('inline-grid h-5 w-5 flex-none place-items-center rounded-sm align-middle text-ink-faint hover:bg-surface-sunken hover:text-brand-text', className)}
    >
      <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden />
    </a>
  );
}
