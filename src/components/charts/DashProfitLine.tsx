'use client';

import { useState } from 'react';
import { niceTicks, profitLine, type WaterfallStep } from '@/components/charts/chart-math';

/**
 * "Revenue to profit" as one line, the way a price chart reads (owner, 1 Dec 2026): the line starts
 * at revenue, falls on each cost (red), rises on each income (green) and stays level through a
 * subtotal (EBITDA, PAT, shown as hollow points). The last figure sits in a tag on the right edge,
 * and a header line gives it with how much of the first figure was kept. Hovering a step shows a
 * guide line and a card with the step's change and the running figure. Plain SVG drawn from the
 * design tokens, so light and dark themes follow the app; every edge is solid (rule R-02).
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

const W = 860;
const H = 300;
const PAD = { l: 18, r: 92, t: 30, b: 44 };

export function DashProfitLine({ steps, valueFormatter = (v) => String(v), height }: { steps: WaterfallStep[]; valueFormatter?: (v: number) => string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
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
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        style={height ? { maxHeight: height } : undefined}
        role="img"
        aria-label={`${firstLabel} ${valueFormatter(start)} to ${lastLabel} ${valueFormatter(end)}: ${points.map((p) => `${p.label} ${valueFormatter(p.value)}`).join(', ')}`}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="dash-profit-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={C.total} stopOpacity={0.2} />
            <stop offset="100%" stopColor={C.total} stopOpacity={0} />
          </linearGradient>
        </defs>

        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r + 8} y1={y(t)} y2={y(t)} stroke={C.grid} strokeWidth={1} />
            <text x={W - PAD.r + 16} y={y(t) + 4} fontSize={11.5} fill={C.muted} className="font-mono">
              {valueFormatter(t)}
            </text>
          </g>
        ))}

        <path d={area} fill="url(#dash-profit-fill)" />

        {points.slice(1).map((p, i) => (
          <line key={`seg-${p.label}`} x1={x(i)} y1={y(points[i].value)} x2={x(i + 1)} y2={y(p.value)} stroke={colour(p.value - points[i].value)} strokeWidth={3} strokeLinecap="round" />
        ))}

        <line x1={x(last)} x2={W - PAD.r + 8} y1={y(end)} y2={y(end)} stroke={C.total} strokeWidth={1} opacity={0.5} />
        <rect x={W - PAD.r + 10} y={y(end) - 11} width={78} height={22} rx={5} fill={C.total} />
        <text x={W - PAD.r + 49} y={y(end) + 4} fontSize={12} fontWeight={700} fill={C.onBrand} textAnchor="middle">
          {valueFormatter(end)}
        </text>

        {h !== null && hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={PAD.t - 8} y2={H - PAD.b} stroke={C.muted} strokeWidth={1} opacity={0.4} /> : null}

        {points.map((p, i) => {
          const total = p.kind === 'total';
          const col = total ? C.total : colour(p.delta);
          const above = total || p.delta >= 0;
          return (
            <g key={p.label}>
              <circle cx={x(i)} cy={y(p.value)} r={total ? 6 : 4.5} fill={total ? C.surface : col} stroke={col} strokeWidth={total ? 3 : 0} />
              <text x={x(i)} y={y(p.value) + (above ? -14 : 22)} fontSize={12} fontWeight={600} fill={col} textAnchor="middle">
                {total ? valueFormatter(p.value) : moveText(p.delta)}
              </text>
              <text x={x(i)} y={H - PAD.b + 24} fontSize={12} fill={C.ink2} textAnchor="middle">
                {p.label}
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
              const tx = hover > points.length / 2 ? x(hover) - 160 : x(hover) + 12;
              return (
                <g pointerEvents="none" data-testid="profit-tooltip">
                  <rect x={tx} y={PAD.t - 6} width={148} height={56} rx={6} fill={C.surface} stroke={C.line} />
                  <text x={tx + 10} y={PAD.t + 14} fontSize={12} fontWeight={600} fill={C.ink}>
                    {h.label}
                  </text>
                  <text x={tx + 10} y={PAD.t + 30} fontSize={12} fill={h.kind === 'total' ? C.total : colour(h.delta)}>
                    {h.kind === 'total' ? valueFormatter(h.value) : `${moveText(h.delta)} this step`}
                  </text>
                  <text x={tx + 10} y={PAD.t + 44} fontSize={12} fill={C.muted}>
                    {`Running ${valueFormatter(h.value)}`}
                  </text>
                </g>
              );
            })()
          : null}
      </svg>
      <div className="flex flex-wrap gap-4 px-1 text-[12.5px] text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-[3px] w-3.5 rounded bg-positive" aria-hidden />
          Adds to profit
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-[3px] w-3.5 rounded bg-danger" aria-hidden />
          Takes from profit
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full border-2 border-brand bg-surface-raised" aria-hidden />
          Subtotal
        </span>
      </div>
    </div>
  );
}
