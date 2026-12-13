import { cn } from '@/lib/utils';
import { AGENT_FAMILY, AGENT_KINDS, agentAccent, type AgentBotState, type AgentKind } from '@/lib/card-agents/agent-kinds';
import { AgentMascot, type MascotState } from '@/components/agents/mascot/AgentMascot';

/**
 * The agent avatar: the agent mascot (owner, 13 Dec 2026: the TP Doc Gen AI family in VCFO
 * colours) for one agent kind. The kind picks the chassis and the accent (`agent-kinds.ts`); the
 * registration agents also carry their role badge, so the GST and LUT agents stay apart at a glance.
 *
 * States: `working` makes the visor bars climb; `review` shows an amber mark; `error` a red one.
 * With a `label` the avatar is an image with that name; without one it is decoration.
 */
const STATE: Record<AgentBotState, MascotState> = { idle: 'idle', working: 'working', review: 'review', error: 'error' };

export function AgentBot({
  kind,
  state = 'idle',
  size = 24,
  label,
  className,
  mascotState,
}: {
  kind: AgentKind;
  state?: AgentBotState;
  size?: number;
  label?: string;
  className?: string;
  /** A richer mascot state (thinking, speaking, done) for the live agents view. */
  mascotState?: MascotState;
}) {
  const look = AGENT_KINDS[kind];
  return (
    <AgentMascot
      chassis={look.chassis}
      accent={agentAccent(kind)}
      state={mascotState ?? STATE[state]}
      size={size}
      glyph={AGENT_FAMILY.includes(kind) ? undefined : look.glyph}
      label={label}
      className={cn('ab-bot', `ab-${state}`, className)}
      data={{ 'data-kind': kind, 'data-state': state }}
    />
  );
}
