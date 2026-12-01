'use client';

import { useId, useState } from 'react';
import { niceTicks, profitLine, type WaterfallStep } from '@/components/charts/chart-math';

/**
 * "Revenue to profit" as one line, the way a price chart reads (owner, 1 Dec 2026): the line starts
 * at revenue, falls on each cost (red), rises on each income (green) and stays level through a
 * subtotal (EBITDA, PAT, shown as hollow points). The last figure sits in a tag on the right edge,
 * and a header line gives it with how much of the first figure was kept. Hovering a step shows a
 * guide line and a card with the step's change and the running figure. Plain SVG drawn from the
 * design tokens, so light and dark themes follow the app; every edge is solid (rule R-02).
 *
 * `compact` draws it for a dashboard column (owner, 1 Dec 2026: the MIS dashboard in three columns):
 * a narrower canvas, no amounts on the axis or in a right-hand tag, figures only on the subtotals,
 * and every exact figure in the hover card. A series of plain figures (clients, service lines) is
 * passed as `total` steps with `header={false}` and `legend="change"`: each segment is green where
 * the next figure is higher and red where it is lower.
 */

const C = {
  up: 'oklch(var(--positive))',
  down: 'oklch(var(--danger))',
  total: 'oklch(var(--brand))',
  flat: 'oklch(var(--ink-muted))',
  grid: 'oklch(var(--line-soft))',
  muted: 'oklch(var(--ink-muted))',
  ink: 'oklch(var(--ink))',
  ink2: 'oklch(var(--ink-2))',
  surface: 'oklch(var(--surface-raised))',
  line: 'oklch(var(--line))',
  onBrand: 'oklch(var(--on-brand))',
};

const FULL = { W: 860, H: 300, PAD: { l: 18, r: 92, t: 30, b: 44 } };
const COMPACT = { W: 440, H: 250, PAD: { l: 10, r: 10, t: 28, b: 40 } };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function DashProfitLine({
  steps,
  valueFormatter = (v) => String(v),
  height,
  compact = false,
  header = true,
  legend = 'profit',
}: {
  steps: WaterfallStep[];
  valueFormatter?: (v: number) => string;
  height?: number;
  compact?: boolean;
  header?: boolean;
  legend?: 'profit' | 'change' | 'none';
}) {
  const [hover, setHover] = useState<number | null>(null);
  const fillId = `dash-profit-fill-${useId().replace(/:/g, '')}`;
  const { W, H, PAD } = compact ? COMPACT : FULL;
  const allTotals = steps.every((s) => s.kind === 'total');
  const { points, start, end, change, kept } = profitLine(steps);
  if (!points.length) return null;

  const values = points.map((p) => p.value);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const lo = ticks[0];
  const hi = ticks.at(-1)!;
  const plotW = W - PAD.l - PAD.r;
  const x = (i: number) => PAD.l + 34 + (i * (plotW - 68)) / Math.max(points.length - 1, 1);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD.t - PAD.b);
  const colour = (d: number) => (Math.abs(d) < 0.5 ? C.flat : d > 0 ? C.up : C.down);
  const moveText = (d: number) => `${d > 0 ? '▲ +' : '▼ '}${valueFormatter(Math.abs(d))}`;
  const area = `M${x(0)},${y(points[0].value)} ${points.map((p, i) => `L${x(i)},${y(p.value)}`).join(' ')} L${x(points.length - 1)},${y(Math.max(lo, 0))} L${x(0)},${y(Math.max(lo, 0))} Z`;
  const last = points.length - 1;
  const firstLabel = points[0].label;
  const lastLabel = points[last].label;
  const h = hover !== null ? points[hover] : null;

  return (
    <div className="flex flex-col gap-1">
      {header ? (
      <div className="flex flex-wrap items-baseline justify-end gap-2 px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{lastLabel}</span>
        <span className="text-[20px] font-bold tabular-nums text-ink">{valueFormatter(end)}</span>
        {change !== 0 ? (
          <span className={`rounded-md px-2 py-0.5 text-[12px] font-semibold tabular-nums ${change < 0 ? 'bg-danger-soft text-danger' : 'bg-positive-soft text-positive'}`}>
            {`${change < 0 ? '▼' : '▲'} ${valueFormatter(Math.abs(change))} from ${firstLabel.toLowerCase()}`}
          </span>
        ) : null}
        {kept !== null ? <span className="rounded-md bg-positive-soft px-2 py-0.5 text-[12px] font-semibold tabular-nums text-positive">{`${(kept * 100).toFixed(1)}% kept`}</span> : null}
      </div>
      ) : null}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        style={height ? { maxHeight: height } : undefined}
        role="img"
        aria-label={`${firstLabel} ${valueFormatter(start)} to ${lastLabel} ${valueFormatter(end)}: ${points.map((p) => `${p.label} ${valueFormatter(p.value)}`).join(', ')}`}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={C.total} stopOpacity={0.2} />
            <stop offset="100%" stopColor={C.total} stopOpacity={0} />
          </linearGradient>
        </defs>

        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r + (compact ? 0 : 8)} y1={y(t)} y2={y(t)} stroke={C.grid} strokeWidth={1} />
            {compact ? null : (
              <text x={W - PAD.r + 16} y={y(t) + 4} fontSize={11.5} fill={C.muted} className="font-mono">
                {valueFormatter(t)}
              </text>
            )}
          </g>
        ))}

        <path d={area} fill={`url(#${fillId})`} />

        {points.slice(1).map((p, i) => (
          <line key={`seg-${p.label}`} x1={x(i)} y1={y(points[i].value)} x2={x(i + 1)} y2={y(p.value)} stroke={colour(p.value - points[i].value)} strokeWidth={3} strokeLinecap="round" />
        ))}

        {compact ? null : (
          <>
            <line x1={x(last)} x2={W - PAD.r + 8} y1={y(end)} y2={y(end)} stroke={C.total} strokeWidth={1} opacity={0.5} />
            <rect x={W - PAD.r + 10} y={y(end) - 11} width={78} height={22} rx={5} fill={C.total} />
            <text x={W - PAD.r + 49} y={y(end) + 4} fontSize={12} fontWeight={700} fill={C.onBrand} textAnchor="middle">
              {valueFormatter(end)}
            </text>
          </>
        )}

        {h !== null && hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={PAD.t - 8} y2={H - PAD.b} stroke={C.muted} strokeWidth={1} opacity={0.4} /> : null}

        {points.map((p, i) => {
          // A series of plain figures colours each point by its move; in compact mode only subtotals carry a figure.
          const total = p.kind === 'total' && !allTotals;
          const col = total ? C.total : colour(p.delta);
          const above = total || p.delta >= 0;
          const label = compact ? (total ? valueFormatter(p.value) : null) : allTotals ? valueFormatter(p.value) : total ? valueFormatter(p.value) : moveText(p.delta);
          const anchor = compact && i === 0 ? 'start' : compact && i === last ? 'end' : 'middle';
          return (
            <g key={p.label}>
              <circle cx={x(i)} cy={y(p.value)} r={total ? 6 : 4.5} fill={total ? C.surface : allTotals && i === 0 ? C.total : col} stroke={allTotals && i === 0 ? C.total : col} strokeWidth={total ? 3 : 0} />
              {label ? (
                <text x={x(i)} y={y(p.value) + (above ? -14 : 22)} fontSize={compact ? 11 : 12} fontWeight={600} fill={col} textAnchor={anchor}>
                  {label}
                </text>
              ) : null}
              <text x={x(i)} y={H - PAD.b + 24} fontSize={compact ? 10.5 : 12} fill={C.ink2} textAnchor="middle">
                {compact ? clip(p.label, Math.max(5, Math.floor((W - PAD.l - PAD.r - 68) / Math.max(points.length - 1, 1) / 5.6))) : p.label}
              </text>
              <rect
                x={x(i) - plotW / points.length / 2}
                y={PAD.t - 10}
                width={plotW / points.length}
                height={H - PAD.t - PAD.b + 10}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                tabIndex={0}
                aria-label={`${p.label}: ${p.kind === 'total' ? valueFormatter(p.value) : `${moveText(p.delta)}, running ${valueFormatter(p.value)}`}`}
              />
            </g>
          );
        })}

        {h !== null && hover !== null
          ? (() => {
              const tw = compact ? 176 : 148;
              const tx = hover > points.length / 2 ? x(hover) - tw - 12 : x(hover) + 12;
              return (
                <g pointerEvents="none" data-testid="profit-tooltip">
                  <rect x={tx} y={PAD.t - 6} width={tw} height={56} rx={6} fill={C.surface} stroke={C.line} />
                  <text x={tx + 10} y={PAD.t + 14} fontSize={12} fontWeight={600} fill={C.ink}>
                    {h.label}
                  </text>
                  <text x={tx + 10} y={PAD.t + 30} fontSize={12} fill={h.kind === 'total' && !allTotals ? C.total : colour(h.delta)}>
                    {h.kind === 'total' ? valueFormatter(h.value) : `${moveText(h.delta)} this step`}
                  </text>
                  <text x={tx + 10} y={PAD.t + 44} fontSize={12} fill={C.muted}>
                    {allTotals ? (hover > 0 ? `${moveText(h.delta)} vs ${clip(points[hover - 1].label, 14)}` : 'Highest first') : `Running ${valueFormatter(h.value)}`}
                  </text>
                </g>
              );
            })()
          : null}
      </svg>
      {legend === 'none' ? null : (
        <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-[12.5px] text-ink-2">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-[3px] w-3.5 rounded bg-positive" aria-hidden />
            {legend === 'change' ? 'Higher than the one before' : 'Adds to profit'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-[3px] w-3.5 rounded bg-danger" aria-hidden />
            {legend === 'change' ? 'Lower than the one before' : 'Takes from profit'}
          </span>
          {legend === 'profit' ? (
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-2.5 w-2.5 rounded-full border-2 border-brand bg-surface-raised" aria-hidden />
              Subtotal
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
