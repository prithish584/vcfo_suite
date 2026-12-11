import { cn } from '@/lib/utils';
import { LegendTip } from '@/components/ui/legend-tip';
import type { ClientHolder, ClientNow } from '@/lib/projects/client-row-facts';

/**
 * The staff Clients lists' shared cells. The facts behind them (stage, Now, next date, health)
 * live in `@/lib/projects/client-row-facts`, so the server's Excel export works them out the
 * same way; they are re-exported here so the pages keep one import.
 */
export * from '@/lib/projects/client-row-facts';

const HOLDER_DOT: Record<ClientHolder, string> = { client: 'bg-warning-mid', sbc: 'bg-info-mid', mca: 'bg-identity-mid' };
const HOLDER_LABEL: Record<ClientHolder, string> = { client: 'Waiting on the client', sbc: 'SBC step', mca: 'With MCA' };

/** 8px square before the step: amber for the client, blue for SBC, violet for MCA. */
export function HolderSquare({ holder, className }: { holder: ClientHolder; className?: string }) {
  return (
    <i
      className={cn('inline-block h-2 w-2 flex-none rounded-[2px]', HOLDER_DOT[holder], className)}
      title={HOLDER_LABEL[holder]}
      aria-label={HOLDER_LABEL[holder]}
      role="img"
    />
  );
}

/** The Now cell: holder square, mono step code in 12px muted, then the step name. */
export function NowCell({ now, className }: { now: ClientNow | null; className?: string }) {
  if (!now) return <span className={cn('text-ink-muted', className)}>—</span>;
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)} title={`${now.code} · ${now.title}`}>
      <HolderSquare holder={now.holder} />
      <span className="min-w-0 truncate">
        <span className="font-mono text-[12px] text-ink-muted">{now.code}</span> · <span className="text-ink-2">{now.title}</span>
      </span>
    </span>
  );
}

/**
 * The colour key of the Clients lists (phase bar colours and holder squares). It shows in a
 * tooltip behind a small (i) on the Phases column head, not as a line under the table.
 */
export function ClientsLegendTip() {
  const sw = 'inline-block h-2 w-2 flex-none rounded-[2px]';
  const item = 'flex items-center gap-1.5 whitespace-nowrap';
  return (
    <LegendTip label="Colour key">
      <span className="grid gap-1">
        <span className={item}>
          <i className={cn(sw, 'bg-positive-mid')} />
          Done
        </span>
        <span className={item}>
          <i className={cn(sw, 'bg-brand')} />
          Current phase
        </span>
        <span className={item}>
          <i className={cn(sw, 'bg-danger-mid')} />
          Stuck
        </span>
        <span className={item}>
          <i className={cn(sw, 'bg-surface-sunken shadow-[inset_0_0_0_1px_oklch(var(--line))]')} />
          Not started
        </span>
        <span className={item}>
          <HolderSquare holder="sbc" />
          SBC step
        </span>
        <span className={item}>
          <HolderSquare holder="client" />
          Waiting on the client
        </span>
        <span className={item}>
          <HolderSquare holder="mca" />
          With MCA
        </span>
      </span>
    </LegendTip>
  );
}
