import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { CHASSIS, type MascotChassis } from '@/lib/card-agents/mascot-chassis';
import type { AgentGlyph } from '@/lib/card-agents/agent-kinds';
import { GLYPH, GLYPH_CENTRE } from '@/components/agents/mascot/glyphs';
import './agent-mascot.css';

/**
 * THE AGENT MASCOT (owner, 13 Dec 2026): the TP Doc Gen AI agent family, rebuilt in VCFO colours.
 * One family: a brushed-metal head, a dark navy visor with the three ascending VCFO bars, an ear
 * pod on each side, a speaker-grille mouth. Each agent has its own chassis (`mascot-chassis.ts`)
 * and its own accent token on the tips, the band and the stand stripe.
 *
 * - `head` (small sizes, chips and lists): the head alone on a square grid, flat metal, still at
 *   rest. `full` (panels and the live agents view): neck, base plate, accent stripe and the VCFO
 *   badge, with brushed gradients and a slow breath.
 * - States: `working` makes the visor bars climb; `thinking` dims them and orbits an accent dot;
 *   `speaking` (handing off) sends rings out of the visor and the grille talks; `done` settles the
 *   bars and draws a check; `review` and `blocked` show an amber mark, `error` a red one.
 * - The metal is a set of CSS variables (`agent-mascot.css`) with a darker gunmetal in dark mode.
 *   All motion stops under prefers-reduced-motion and the shell's reduce-motion switch.
 *
 * With a `label` the mascot is an image with that name; without one it is decoration.
 */
export type MascotState = 'idle' | 'working' | 'thinking' | 'speaking' | 'done' | 'review' | 'blocked' | 'error';

/** The head grid: the head and its top, square, on the 120 grid. */
const HEAD_BOX = [14, 11, 92, 92] as const;
const CX = 60;
const BAR_W = 4.2;
const BAR_GAP = 3;
const BAR_H = [6, 9.5, 13] as const;
const GRILLE = [4, 6, 8, 6, 4] as const;

const MARK: Partial<Record<MascotState, string>> = {
  review: 'oklch(var(--warning-mid))',
  blocked: 'oklch(var(--warning-mid))',
  error: 'oklch(var(--danger-mid))',
};

export interface AgentMascotProps {
  chassis: MascotChassis;
  /** CSS colour of the agent's accent, usually `oklch(var(--agent-*))`. */
  accent: string;
  state?: MascotState;
  /** Width in px. `full` is taller than wide. */
  size?: number;
  /** Defaults to `head` below 64px and `full` from 64px. */
  variant?: 'head' | 'full';
  /** A role badge (registration agents): the glyph on the accent, at the bottom right. */
  glyph?: AgentGlyph;
  label?: string;
  className?: string;
  /** Extra attributes for the root svg (data-kind, data-state). */
  data?: Record<`data-${string}`, string>;
}

export function AgentMascot({ chassis, accent, state = 'idle', size = 24, variant, glyph, label, className, data }: AgentMascotProps) {
  const rawId = useId();
  const full = (variant ?? (size >= 64 ? 'full' : 'head')) === 'full';
  // Gradient ids only in the full figure: the small head is flat, so it needs no ids at all.
  const uid = `am${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const paint = (gradient: string, flat: string) => (full ? `url(#${uid}${gradient})` : `var(${flat})`);

  const shape = CHASSIS[chassis];
  const [x, y, w, h, r] = shape.head;
  const bottom = y + h;
  const vw = Math.min(w - 14, 44);
  const vh = 20;
  const vx = CX - vw / 2;
  const vy = y + shape.visorTop;
  const height = bottom + 44;
  const viewBox = full ? `0 0 120 ${height}` : HEAD_BOX.join(' ');
  const pxHeight = full ? Math.round((size * height) / 120) : size;
  const mark = MARK[state];

  const stem = 'var(--am-stem)';
  const edge = 'var(--am-edge)';
  const tip = (tx: number, ty: number) => (
    <>
      {full ? <circle className="am-tipglow" cx={tx} cy={ty} r="7" fill={accent} opacity=".18" /> : null}
      <circle cx={tx} cy={ty} r="4" fill={accent} />
    </>
  );

  const TOP: Record<MascotChassis, ReactNode> = {
    host: (
      <>
        <path d={`M50 ${y + 3} L43 ${y - 18} M70 ${y + 3} L77 ${y - 18}`} stroke={stem} strokeWidth="3" strokeLinecap="round" />
        {tip(43, y - 20)}
        {tip(77, y - 20)}
      </>
    ),
    hopper: (
      <>
        <path d={`M42 ${y + 2} L36 ${y - 12} H84 L78 ${y + 2} Z`} fill={paint('mt', '--am-mid')} stroke={edge} />
        <rect x="48" y={y - 9} width="24" height="3" rx="1.5" fill="var(--am-slot)" />
        <g className="am-doc">
          <rect x="52" y={y - 20} width="16" height="11" rx="1.5" fill="var(--am-paper)" stroke={edge} />
          <rect x="55" y={y - 17} width="10" height="1.6" rx=".8" fill={accent} />
        </g>
      </>
    ),
    dish: (
      <>
        <path d={`M60 ${y + 2} V${y - 10}`} stroke={stem} strokeWidth="3" strokeLinecap="round" />
        <path d={`M42 ${y - 12} Q60 ${y - 2} 78 ${y - 12}`} fill="none" stroke="var(--am-lo)" strokeWidth="4" strokeLinecap="round" />
        {tip(60, y - 20)}
      </>
    ),
    binder: (
      <>
        <rect x={x + 2} y={y - 8} width={w - 4} height="12" rx="5" fill={accent} />
        <rect x="44" y={y - 15} width="6" height="14" rx="3" fill={stem} />
        <rect x="70" y={y - 15} width="6" height="14" rx="3" fill={stem} />
      </>
    ),
    page: (
      <>
        <path d={`M53 ${y + 2} L47 ${y - 14}`} stroke={stem} strokeWidth="3" strokeLinecap="round" />
        <path d={`M44.2 ${y - 13.5} L49.4 ${y - 11.6} L44.6 ${y - 22} Z`} fill={accent} />
      </>
    ),
    flag: (
      <>
        <path d={`M60 ${y + 2} V${y - 22}`} stroke={stem} strokeWidth="3" strokeLinecap="round" />
        <path className="am-flag" d={`M61 ${y - 23} L78 ${y - 18} L61 ${y - 12} Z`} fill={accent} />
      </>
    ),
  };

  const head =
    chassis === 'page' ? (
      <>
        <path
          d={`M${x + r} ${y} H${x + w - 12} L${x + w} ${y + 12} V${bottom - r} Q${x + w} ${bottom} ${x + w - r} ${bottom} H${x + r} Q${x} ${bottom} ${x} ${bottom - r} V${y + r} Q${x} ${y} ${x + r} ${y} Z`}
          fill={paint('mt', '--am-mid')}
          stroke={edge}
        />
        <path d={`M${x + w - 12} ${y} V${y + 12} H${x + w}`} fill="var(--am-fold)" stroke={edge} />
      </>
    ) : (
      <rect x={x} y={y} width={w} height={h} rx={r} fill={paint('mt', '--am-mid')} stroke={edge} />
    );

  const ears = shape.ears ? (
    <>
      <rect x={x - 7} y={vy - 1} width="9" height="22" rx="4" fill={paint('er', '--am-lo')} stroke={edge} />
      <rect x={x + w - 2} y={vy - 1} width="9" height="22" rx="4" fill={paint('er', '--am-lo')} stroke={edge} />
    </>
  ) : null;

  const bx0 = CX - (3 * BAR_W + 2 * BAR_GAP) / 2;
  const base = vy + vh - 4;
  const visor = (
    <g className="am-visor">
      <rect x={vx} y={vy} width={vw} height={vh} rx="7" fill={paint('vz', '--am-visor')} stroke="var(--am-visor-edge)" />
      <rect x={vx + 3} y={vy + 2} width={vw - 6} height="4" rx="2" fill="var(--am-gloss)" />
      <g className="am-bars" filter={full ? `url(#${uid}gl)` : undefined}>
        {BAR_H.map((bh, i) => {
          const bx = bx0 + i * (BAR_W + BAR_GAP);
          return (
            <rect
              key={i}
              className={`am-bar am-b${i}`}
              x={bx}
              y={base - bh}
              width={BAR_W}
              height={bh}
              rx="1.4"
              fill={paint(`b${i}`, `--am-bar-${i}-hi`)}
              style={{ transformOrigin: `${bx + BAR_W / 2}px ${base}px` }}
            />
          );
        })}
      </g>
      {state === 'done' ? (
        <path className="am-check" d={`M${CX - 7} ${vy + 10} l5 5 l9 -9`} fill="none" stroke="oklch(var(--positive-mid))" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      ) : null}
      {mark ? (
        <g className="am-mark" fill={mark}>
          <rect x={CX - 1.6} y={vy + 4} width="3.2" height="7" rx="1.6" />
          <circle cx={CX} cy={vy + 14.5} r="1.8" />
        </g>
      ) : null}
    </g>
  );

  const gn = w < 50 ? 3 : 5;
  const grilleBars = GRILLE.slice((5 - gn) / 2, (5 - gn) / 2 + gn);
  const gy = vy + vh + 7;
  const gx0 = CX - (gn * 5 - 2) / 2;
  const grille = (
    <g className="am-grille">
      {grilleBars.map((gh, i) => (
        <rect
          key={i}
          className={`am-g am-g${i}`}
          x={gx0 + i * 5}
          y={gy + (8 - gh) / 2}
          width="3"
          height={gh}
          rx="1.5"
          fill="var(--am-grille)"
          style={{ transformOrigin: `${gx0 + i * 5 + 1.5}px ${gy + 4}px` }}
        />
      ))}
    </g>
  );

  const fx = (
    <>
      {state === 'speaking' ? (
        <g className="am-rings" fill="none" stroke={accent} strokeWidth="1.6">
          <circle cx={CX} cy={vy + vh / 2} r="12" />
          <circle cx={CX} cy={vy + vh / 2} r="12" />
        </g>
      ) : null}
      {state === 'thinking' ? (
        <g className="am-orbit" style={{ transformOrigin: `60px ${y + h / 2}px` }}>
          <circle cx={60 - (w / 2 + 16)} cy={y + h / 2} r="3" fill={accent} />
        </g>
      ) : null}
    </>
  );

  // The role badge: a cut-out ring in the card colour, the accent disc and the glyph, scaled from its 24 grid.
  const bc = full ? ([92, bottom + 6] as const) : ([88, 86] as const);
  const roleBadge = glyph ? (
    <g className="am-role" data-glyph={glyph}>
      <circle cx={bc[0]} cy={bc[1]} r="19.5" fill="oklch(var(--surface-raised))" />
      <circle cx={bc[0]} cy={bc[1]} r="17" fill={accent} />
      <g
        className="am-glyph"
        stroke="oklch(var(--on-status))"
        fill="none"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={`translate(${bc[0]} ${bc[1]}) scale(3.3) translate(${-GLYPH_CENTRE} ${-GLYPH_CENTRE})`}
      >
        {GLYPH[glyph]}
      </g>
    </g>
  ) : null;

  return (
    <svg
      className={cn('am flex-none', full ? 'am-full' : 'am-head', `am-${state}`, `am-${chassis}`, className)}
      width={size}
      height={pxHeight}
      viewBox={viewBox}
      data-chassis={chassis}
      data-mascot-state={state}
      {...data}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: 'false' })}
    >
      {label ? <title>{label}</title> : null}
      {full ? (
        <defs>
          <linearGradient id={`${uid}mt`} x1="0" y1="0" x2=".35" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--am-hi)' }} />
            <stop offset=".55" style={{ stopColor: 'var(--am-mid)' }} />
            <stop offset="1" style={{ stopColor: 'var(--am-lo)' }} />
          </linearGradient>
          <linearGradient id={`${uid}er`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--am-mid)' }} />
            <stop offset="1" style={{ stopColor: 'var(--am-lo)' }} />
          </linearGradient>
          <linearGradient id={`${uid}pl`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--am-plate-hi)' }} />
            <stop offset="1" style={{ stopColor: 'var(--am-plate-lo)' }} />
          </linearGradient>
          <linearGradient id={`${uid}vz`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--am-visor-hi)' }} />
            <stop offset="1" style={{ stopColor: 'var(--am-visor)' }} />
          </linearGradient>
          {[0, 1, 2].map((i) => (
            <linearGradient key={i} id={`${uid}b${i}`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" style={{ stopColor: `var(--am-bar-${i})` }} />
              <stop offset="1" style={{ stopColor: `var(--am-bar-${i}-hi)` }} />
            </linearGradient>
          ))}
          <filter id={`${uid}gl`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="1.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
      ) : null}
      {fx}
      <g className="am-body">
        {TOP[chassis]}
        {ears}
        {head}
        {visor}
        {grille}
        {full ? (
          <>
            <rect x="52" y={bottom - 1} width="16" height="7" rx="2" fill="var(--am-neck)" />
            <rect x="37" y={bottom + 5} width="46" height="8" rx="4" fill={`url(#${uid}pl)`} />
            <rect x="40" y={bottom + 16} width="40" height="3" rx="1.5" fill={accent} />
          </>
        ) : null}
      </g>
      {full ? (
        <>
          <ellipse className="am-shadow" cx="60" cy={bottom + 24} rx="26" ry="3" fill="var(--am-shadow)" opacity=".12" />
          <g className="am-badge" transform={`translate(60 ${bottom + 34})`}>
            <rect x="-22" y="-7" width="44" height="14" rx="7" fill="oklch(var(--surface-raised))" stroke="oklch(var(--line))" />
            <rect x="-16" y="0" width="2" height="2.5" rx=".6" fill="var(--am-bar-0)" />
            <rect x="-13" y="-1.6" width="2" height="4.1" rx=".6" fill="var(--am-bar-1)" />
            <rect x="-10" y="-3.2" width="2" height="5.7" rx=".6" fill="var(--am-bar-2)" />
            <text x="5" y="2.6" textAnchor="middle" fontFamily="Roboto Mono,ui-monospace,monospace" fontSize="6.6" fontWeight="600" letterSpacing=".6" fill="oklch(var(--ink-2))">
              VCFO
            </text>
          </g>
        </>
      ) : null}
      {roleBadge}
    </svg>
  );
}
