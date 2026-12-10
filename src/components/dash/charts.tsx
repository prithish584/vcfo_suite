'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ringTextFits } from '@/components/charts/chart-math';

/**
 * Small status charts (VCFO Spectrum R-25; prototype cards/Donut and cards/StackedBar). Status
 * colours only, a legend beside or under the mark, the value right-aligned in the legend.
 *
 *   <Donut segments={[{ label: 'Done', value: 12, tone: 'ok' }, ...]} total={20} unit="filings" />
 *   <StackedBar title="Open steps" total={42} segments={...} />
 *
 * Pass `onSegment` to make each ring part and legend row a button (drill on click).
 */

export type SegmentTone = 'accent' | 'ok' | 'warn' | 'bad' | 'violet' | 'teal' | 'idle' | 'navy';

export interface Segment {
  label: string;
  value: number;
  tone: SegmentTone;
  /** Optional key passed back to `onSegment`; the label is used when it is missing. */
  key?: string;
}

/** Fill class per tone, for bars, swatches and dots. */
export const SEGMENT_FILL: Record<SegmentTone, string> = {
  accent: 'bg-brand',
  ok: 'bg-positive-mid',
  warn: 'bg-warning-mid',
  bad: 'bg-danger-mid',
  violet: 'bg-identity-mid',
  teal: 'bg-waiting-mid',
  idle: 'bg-upcoming-mid',
  navy: 'bg-navy',
};

/** `text`: a short figure drawn on the ring at the middle of the part (a share such as "49.9%"); left out, the part has none. */
type RingPart = { value: number; stroke?: string; className?: string; label?: string; text?: string; textColor?: string; onClick?: () => void };

/**
 * The parts' `text` on the ring, each centred on the middle of its part (twelve o'clock is the
 * start, clockwise, as the ring draws them), white with a soft shadow so it reads on every colour.
 * A text that does not fit its part (`ringTextFits`) is left out.
 */
function ringTexts(shown: RingPart[], total: number, size: number, r: number, thickness: number): ReactNode {
  if (!total || !shown.some((p) => p.text)) return null;
  const fontSize = Math.min(11, Math.max(8, Math.round(thickness * 0.46)));
  const gap = shown.length > 1 ? (2 / 360) * 2 * Math.PI * r : 0;
  let before = 0;
  return shown.map((p, i) => {
    const sweep = (p.value / total) * 2 * Math.PI;
    const angle = ((before + p.value / 2) / total) * 2 * Math.PI;
    before += p.value;
    if (!p.text || !ringTextFits(p.text, fontSize, sweep, angle, r, thickness, gap)) return null;
    return (
      <span
        key={i}
        aria-hidden
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-semibold leading-none tabular-nums text-white"
        style={{
          left: size / 2 + r * Math.sin(angle),
          top: size / 2 - r * Math.cos(angle),
          fontSize,
          // A light part (a grey "no margin" slice) takes dark text with no shadow.
          ...(p.textColor ? { color: p.textColor } : { textShadow: '0 0 2px rgb(0 0 0 / 0.55)' }),
        }}
      >
        {p.text}
      </span>
    );
  });
}

/**
 * The bare ring: 12px thick (scaled for other sizes), parts in order from twelve o'clock, a 2°
 * gap between parts when there is more than one. `children` sit in the centre.
 */
export function DonutRing({
  parts,
  size = 84,
  thickness = 12,
  children,
  className,
}: {
  parts: RingPart[];
  size?: number;
  thickness?: number;
  children?: ReactNode;
  className?: string;
}) {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((a, p) => a + p.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const gap = shown.length > 1 ? (2 / 360) * c : 0;
  let offset = 0;
  return (
    <div className={cn('relative flex-none', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        {total === 0 ? (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="oklch(var(--line-soft))" strokeWidth={thickness} />
        ) : (
          shown.map((p, i) => {
            const len = (p.value / total) * c;
            const dash = Math.max(0, len - gap);
            const el = (
              <circle
                key={i}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={p.stroke ?? 'currentColor'}
                className={cn(p.className, p.onClick && 'cursor-pointer transition-opacity hover:opacity-80')}
                strokeWidth={thickness}
                strokeDasharray={`${dash} ${c - dash}`}
                strokeDashoffset={-offset}
                onClick={p.onClick}
              />
            );
            offset += len;
            return el;
          })
        )}
      </svg>
      {children ? <span className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</span> : null}
      {ringTexts(shown, total, size, r, thickness)}
    </div>
  );
}

