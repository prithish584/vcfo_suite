'use client';

import type { BlockOf } from '@/data/ask/blocks';
import { DashBarChart } from '@/components/charts';
import { BLOCK_FRAME, BlockTitle, ToneDot } from './shared';

/** The first chart series colour, from the design tokens. */
const BAR_COLOUR = 'oklch(var(--data-1))';

/**
 * Amounts from the books. Amounts arrive formatted and are printed as given. Buckets are drawn
 * with the shared bar chart; the same amounts are listed under it, so the chart is never the only
 * place a number appears.
 */
export function LedgerBlock({ block }: { block: BlockOf<'ledger'> }) {
  const amountOf = new Map((block.buckets ?? []).map((bucket) => [bucket.value, bucket.amount]));
  return (
    <section>
      <BlockTitle>{block.title ?? 'Ledger'}</BlockTitle>
      <div className={BLOCK_FRAME}>
        <ul className="divide-y divide-line">
          {block.rows.map((row, i) => (
            <li key={`${i}-${row.label}`} className="flex items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[13px] text-ink">
                  {row.tone ? <ToneDot tone={row.tone} /> : null}
                  <span className="min-w-0 truncate">{row.label}</span>
                </span>
                {row.sub ? <span className="block truncate text-[12px] text-ink-muted">{row.sub}</span> : null}
              </span>
              <span className="flex-none whitespace-nowrap text-right text-[13px] font-medium tabular-nums text-ink">{row.amount}</span>
            </li>
          ))}
        </ul>
        {block.total ? (
          <p className="flex items-center justify-between gap-2 border-t border-line-strong bg-surface-sunken px-3 py-2 text-[13px] font-semibold text-ink">
            <span className="min-w-0 truncate">{block.total.label}</span>
            <span className="flex-none whitespace-nowrap tabular-nums">{block.total.amount}</span>
          </p>
        ) : null}
        {block.buckets ? (
          <div className="border-t border-line px-3 py-2.5">
            <div aria-hidden>
              <DashBarChart
                data={block.buckets.map((bucket) => ({ label: bucket.label, value: bucket.value }))}
                categoryKey="label"
                series={[{ key: 'value', label: 'Amount', color: BAR_COLOUR }]}
                height={132}
                hideValueAxis
                valueFormatter={(value) => amountOf.get(Number(value)) ?? String(value ?? '')}
              />
            </div>
            <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(96px,1fr))] gap-x-3 gap-y-1.5">
              {block.buckets.map((bucket, i) => (
                <div key={`${i}-${bucket.label}`} className="min-w-0">
                  <dt className="truncate text-[12px] text-ink-muted">{bucket.label}</dt>
                  <dd className="text-[13px] font-medium tabular-nums text-ink">{bucket.amount}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </div>
    </section>
  );
}
