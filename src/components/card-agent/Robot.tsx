import { cn } from '@/lib/utils';
import { AgentBot } from '@/components/card-agent/AgentBot';
import { AgentMascot, type MascotState } from '@/components/agents/mascot/AgentMascot';
import { traitsFor } from '@/components/card-agent/avatars/traits';
import { mascotKindOf } from '@/lib/card-agents/agent-kinds';
import { MASCOT_CHASSIS } from '@/lib/card-agents/mascot-chassis';

/**
 * The card agent's robot: the agent mascot (owner, 13 Dec 2026: the TP Doc Gen AI agent family
 * in VCFO colours, `components/agents/mascot/`).
 *
 * - An agent with a kind (`agent-kinds.ts`: the registration agents, the onboarding family and
 *   Ask VCFO) draws its kind (`AgentBot`): its chassis and accent, not the lead colour in `color`.
 * - Any other agent (the leads, the filing agents) draws the mascot in `color`, on the chassis its
 *   face order gives it (`avatars/traits.ts`), so neighbours never look alike.
 *
 * Moods: `working` makes the visor bars climb; `done` draws a check; `blocked` shows an amber mark.
 * With a `label` the robot is an image with that name; without one it is decoration.
 */
export type RobotMood = 'idle' | 'working' | 'done' | 'blocked';

const MOOD: Record<RobotMood, MascotState> = { idle: 'idle', working: 'working', done: 'done', blocked: 'blocked' };

export function Robot({
  color,
  mood = 'idle',
  size = 56,
  label,
  className,
  agentId,
}: {
  color: string;
  /** The card agent's task id (`gst-reg-01`): draws its own character instead of the shared robot. */
  agentId?: string;
  mood?: RobotMood;
  size?: number;
  label?: string;
  className?: string;
}) {
  const kind = mascotKindOf(agentId);
  if (kind) {
    return (
      <AgentBot
        kind={kind}
        state={mood === 'working' ? 'working' : 'idle'}
        mascotState={MOOD[mood]}
        size={size}
        label={label}
        className={cn(mood === 'blocked' && 'opacity-50', className)}
      />
    );
  }
  const chassis = agentId ? MASCOT_CHASSIS[traitsFor(agentId).head % MASCOT_CHASSIS.length]! : 'host';
  return (
    <AgentMascot
      chassis={chassis}
      accent={color}
      state={MOOD[mood]}
      size={size}
      label={label}
      className={cn(mood === 'blocked' && 'opacity-50', className)}
    />
  );
}
