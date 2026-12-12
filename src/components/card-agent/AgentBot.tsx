import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { AGENT_KINDS, agentAccent, type AgentBotState, type AgentGlyph, type AgentKind } from '@/lib/card-agents/agent-kinds';
import './card-agent.css';

/**
 * The agent avatar (owner, 12 Dec 2026): one calm robot head on a 24 × 24 grid, the same for every
 * agent, and a role badge at the bottom-right that tells agents apart: the kind's glyph on the
 * kind's accent (`agent-kinds.ts`). Original drawing; no copied assets.
 *
 * - Head: a rounded rectangle in a 2px `currentColor` stroke, transparent inside, so it sits on
 *   any surface in light and dark mode.
 * - A short antenna with an accent dot; two square eyes; no mouth.
 * - States: `working` pulses the antenna dot (stops under reduced motion, card-agent.css);
 *   `review` rings the badge amber; `error` rings it red and turns the antenna dot red.
 *
 * With a `label` the avatar is an image with that name; without one it is decoration.
 */
const GLYPH: Record<AgentGlyph, ReactNode> = {
  inbox: (
    <>
      <path d="M15.6 18.6h1.8l.6 1h1l.6-1h1.8" />
      <path d="M15.6 18.6l.9-2.4h4l.9 2.4v1.9h-5.8z" />
    </>
  ),
  pen: (
    <>
      <path d="M16.2 20.8l.4-1.7 3.3-3.3 1.3 1.3-3.3 3.3z" />
    </>
  ),
  bars: <path d="M16.3 20.6v-1.8M18.5 20.6v-4.2M20.7 20.6v-2.9" />,
  percent: (
    <>
      <path d="M20.6 16.4l-4.2 4.2" />
      <circle cx="16.9" cy="16.9" r=".75" />
      <circle cx="20.1" cy="20.1" r=".75" />
    </>
  ),
  umbrella: (
    <>
      <path d="M15.6 18.4a2.9 2.9 0 0 1 5.8 0z" />
      <path d="M18.5 18.4v1.9a.7.7 0 0 1-1.4 0" />
    </>
  ),
  factory: <path d="M15.8 20.9v-3.5l1.8 1.1v-1.1l1.8 1.1v-2.9h1.8v5.3z" />,
  briefcase: (
    <>
      <rect x="15.9" y="17.2" width="5.2" height="3.6" rx=".7" />
      <path d="M17.6 17.2v-.9h1.8v.9" />
    </>
  ),
  awning: (
    <>
      <path d="M15.7 17.9l.7-1.9h4.2l.7 1.9z" />
      <path d="M16.3 17.9v2.9h4.4v-2.9" />
    </>
  ),
  globe: (
    <>
      <circle cx="18.5" cy="18.5" r="2.7" />
      <path d="M15.8 18.5h5.4M18.5 15.8c-1.4 1.6-1.4 3.8 0 5.4M18.5 15.8c1.4 1.6 1.4 3.8 0 5.4" />
    </>
  ),
  doc: (
    <>
      <path d="M16.8 15.9h2.4l1.5 1.5v3.7h-3.9z" />
      <path d="M17.6 18.6h2.2M17.6 19.9h1.6" />
    </>
  ),
  grid: (
    <>
      <circle cx="17.2" cy="17.2" r=".7" />
      <circle cx="19.8" cy="17.2" r=".7" />
      <circle cx="17.2" cy="19.8" r=".7" />
      <circle cx="19.8" cy="19.8" r=".7" />
    </>
  ),
};

const RING: Partial<Record<AgentBotState, string>> = {
  review: 'oklch(var(--warning-mid))',
  error: 'oklch(var(--danger-mid))',
};

export function AgentBot({
  kind,
  state = 'idle',
  size = 24,
  label,
  className,
}: {
  kind: AgentKind;
  state?: AgentBotState;
  size?: number;
  label?: string;
  className?: string;
}) {
  const look = AGENT_KINDS[kind];
  const accent = agentAccent(kind);
  const ring = RING[state];
  return (
    <svg
      className={cn('ab-bot flex-none text-ink-2', `ab-${state}`, className)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      data-kind={kind}
      data-state={state}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: 'false' })}
    >
      {label ? <title>{label}</title> : null}
      {/* Antenna and its accent dot. */}
      <path d="M11 6.5V4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle className="ab-dot" cx="11" cy="2.6" r="1.5" fill={state === 'error' ? ring : accent} />
      {/* Head: rounded rectangle, transparent fill. */}
      <rect x="2" y="6.5" width="18" height="13" rx="3.5" stroke="currentColor" strokeWidth="2" />
      {/* Two square eyes, no mouth. */}
      <rect x="6.3" y="10.6" width="2.8" height="2.8" rx=".5" fill="currentColor" />
      <rect x="12.9" y="10.6" width="2.8" height="2.8" rx=".5" fill="currentColor" />
      {/* Role badge: a cut-out ring in the card colour, the accent disc and the glyph. */}
      <circle cx="18.5" cy="18.5" r="5.6" fill="oklch(var(--surface-raised))" />
      {ring ? <circle className="ab-ring" cx="18.5" cy="18.5" r="5.4" stroke={ring} strokeWidth="1.4" /> : null}
      <circle cx="18.5" cy="18.5" r={ring ? 4.2 : 5} fill={accent} />
      <g
        className="ab-glyph"
        stroke="oklch(var(--on-status))"
        fill="none"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={ring ? 'translate(18.5 18.5) scale(.84) translate(-18.5 -18.5)' : undefined}
        data-glyph={look.glyph}
      >
        {GLYPH[look.glyph]}
      </g>
    </svg>
  );
}
