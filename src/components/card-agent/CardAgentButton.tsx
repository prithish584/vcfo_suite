'use client';

import { useEffect } from 'react';
import { useAskOptional } from '@/components/ask/ask-context';
import { useCardAgentInfo } from '@/hooks/use-card-agent';
import { cn } from '@/lib/utils';
import { useCardAgentContext } from './card-agent-context';
import { LevelBadge } from './LevelBadge';
import { Robot } from './Robot';

/**
 * The card agent's robot as a button in the page header, in place of the corner dock. A filing's
 * robot floated over the filing and hid its content (owner report, Dec 2026: "keep it anywhere as
 * it doesn't block the view"), so the filing page puts it here and the dock stays hidden. Same
 * rules as the dock: staff shell only, not on phones (the panel does not open there), and only
 * once the page's card has a robot. Clicking it opens the card panel and closes the Ask VCFO chat.
 */
export function CardAgentButton({ className }: { className?: string }) {
  const ctx = useCardAgentContext();
  const ask = useAskOptional();
  const card = ctx?.card ?? null;
  const info = useCardAgentInfo(card);
  const lead = info.data?.agents[0];
  const showInline = ctx?.showInline;

  // Hide the corner dock for as long as this page shows the robot here.
  useEffect(() => (showInline ? showInline() : undefined), [showInline]);

  if (!ctx || !card || !lead || ask?.pageOpen) return null;
  const open = ctx.open;
  const more = (info.data?.agents.length ?? 1) - 1;

  return (
    <button
      type="button"
      onClick={ctx.toggle}
      aria-expanded={open}
      aria-controls="card-agent-panel"
      aria-label={`${open ? 'Close' : 'Open'} ${lead.name}, ${lead.levelLabel}`}
      className={cn(
        'hidden h-9 flex-none items-center gap-1.5 rounded-md border-1.5 bg-surface-raised py-0.5 pl-1 pr-2 text-[13px] font-medium text-ink transition-colors hover:bg-hover md:inline-flex',
        'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/40',
        className,
      )}
      style={{ borderColor: lead.colour }}
    >
      <Robot color={lead.colour} agentId={lead.taskId} mood={open ? 'working' : 'idle'} size={26} />
      <span className="max-w-[140px] truncate">{lead.name}</span>
      {more > 0 ? <span className="text-[12px] font-normal text-ink-muted">+{more}</span> : null}
      <LevelBadge level={lead.level} />
    </button>
  );
}
