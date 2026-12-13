import type { ReactNode } from 'react';
import type { AgentGlyph } from '@/lib/card-agents/agent-kinds';

/**
 * Role badge glyphs, drawn on a 24 × 24 grid around the badge centre (18.5, 18.5) in a 1.1 stroke.
 * The mascot scales them into its own grid (`AgentMascot.tsx`).
 */
export const GLYPH_CENTRE = 18.5;

export const GLYPH: Record<AgentGlyph, ReactNode> = {
  scale: (
    <>
      <path d="M18.5 15.9v4.9M16.6 20.8h3.8M15.9 16.9h5.2" />
      <path d="M15.9 16.9l-.9 2a.9.9 0 0 0 1.8 0zM21.1 16.9l-.9 2a.9.9 0 0 0 1.8 0z" />
    </>
  ),
  calendar: (
    <>
      <rect x="15.8" y="16.5" width="5.4" height="4.4" rx=".7" />
      <path d="M15.8 18h5.4M17.3 15.8v1.3M19.7 15.8v1.3" />
    </>
  ),
  inbox: (
    <>
      <path d="M15.6 18.6h1.8l.6 1h1l.6-1h1.8" />
      <path d="M15.6 18.6l.9-2.4h4l.9 2.4v1.9h-5.8z" />
    </>
  ),
  pen: <path d="M16.2 20.8l.4-1.7 3.3-3.3 1.3 1.3-3.3 3.3z" />,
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
