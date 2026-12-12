'use client';

import { Robot } from '@/components/card-agent/Robot';
import { AgentBot } from '@/components/card-agent/AgentBot';
import { leadAvatarId } from '@/components/card-agent/avatars/traits';
import { CARD_AGENT_COLOUR } from '@/lib/card-agents/card-agents';
import { ASK_AGENT_TASK_ID } from '@/lib/card-agents/overview';
import type { AssistAgentId } from '@/lib/assist-agents/catalog';
import { WORKER_STATE_LABEL, type WorkerState } from '@/lib/assist-agents/leads';
import { cn } from '@/lib/utils';

/**
 * The faces of the Agents hierarchy: VCFO, the eight leads (their own characters, `lead:<id>`)
 * and the worker state dot. Colours are data and status tokens, so they read in light and dark.
 */

export function LeadAvatar({ lead, size = 16, className, label }: { lead: AssistAgentId; size?: number; className?: string; label?: string }) {
  return <Robot color={CARD_AGENT_COLOUR[lead]} agentId={leadAvatarId(lead)} size={size} className={cn('flex-none', className)} label={label} />;
}

export function VcfoAvatar({ size = 16, className, label }: { size?: number; className?: string; label?: string }) {
  return <Robot color="oklch(var(--brand))" agentId={ASK_AGENT_TASK_ID} size={size} className={cn('flex-none', className)} label={label} />;
}

/** The Agents group itself: the agent avatar with the group badge (no shared plain robot). */
export function AgentsAvatar({ size = 16, className }: { size?: number; className?: string }) {
  return <AgentBot kind="agents" size={size} className={cn('flex-none', className)} />;
}

const DOT: Record<WorkerState, string> = {
  your_turn: 'bg-waiting-mid',
  running: 'bg-brand',
  off: 'bg-danger-mid',
  built: 'bg-positive-mid',
  later: 'bg-upcoming-mid',
};

export function WorkerDot({ state, className }: { state: WorkerState; className?: string }) {
  return (
    <span className={cn('inline-block h-2 w-2 flex-none rounded-full', DOT[state], className)} title={WORKER_STATE_LABEL[state]}>
      <span className="sr-only">{WORKER_STATE_LABEL[state]}</span>
    </span>
  );
}
