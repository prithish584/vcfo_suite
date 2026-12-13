'use client';

import { AgentBot } from '@/components/card-agent/AgentBot';
import type { MascotState } from '@/components/agents/mascot/AgentMascot';
import { CREW, DOING, type AgentCrew, type CrewAgent, type CrewHandoff } from '@/lib/ask/agent/crew';
import { AGENT_KINDS, agentAccent } from '@/lib/card-agents/agent-kinds';
import { cn } from '@/lib/utils';
import './agent-crew.css';

/**
 * THE AGENT CREW PANEL (owner, 13 Dec 2026: "there should be animations... a flow of what's
 * happening, the communication between them"). Ask VCFO's work shown as six agents on a stage:
 * a wire lights up for each hand-off, a packet with what was handed flies along it, the agent
 * holding the work glows and works, and a short log says who handed what to whom.
 *
 * The stage is drawn in a fixed 1000 × 440 box, so the wires and the agents stay lined up at any
 * width. Reduced motion stops the packet and the moving dashes; the log and the states remain.
 */

const W = 1000;
const H = 440;
/** Where each agent stands on the stage, in stage units. */
const POS: Record<CrewAgent, [number, number]> = {
  vcfo: [90, 230],
  intake: [270, 120],
  applicability: [440, 310],
  calendar: [610, 120],
  drafter: [780, 310],
  reporter: [920, 150],
};
/** The packet pill's width in stage units for its label. */
const packetWidth = (label: string) => label.length * 15 + 40;
/** How many hand-offs the log shows, newest last. */
const LOG_SHOWN = 5;

/** The short name of a crew agent ("Intake"). */
export function crewName(agent: CrewAgent): string {
  return AGENT_KINDS[agent].name.replace(/ Agent$/, '');
}

/** The wire between two agents: a soft S between them, or an arc over the top when the work goes back to VCFO. */
export function wirePath(from: CrewAgent, to: CrewAgent): string {
  const [x1, y1] = POS[from];
  const [x2, y2] = POS[to];
  if (to === 'vcfo') return `M${x1} ${y1} C${x1} 0 ${x2} 0 ${x2} ${y2}`;
  const mx = (x1 + x2) / 2;
  return `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
}

/** The mood of each agent: the holder works, the one that just handed off speaks, the rest are done or waiting. */
function moods(crew: AgentCrew): Record<CrewAgent, MascotState> {
  const touched = new Set<CrewAgent>(['vcfo']);
  for (const h of crew.handoffs) {
    touched.add(h.from);
    touched.add(h.to);
  }
  const last = crew.handoffs.at(-1);
  const out = {} as Record<CrewAgent, MascotState>;
  for (const agent of CREW as CrewAgent[]) {
    if (crew.done) out[agent] = touched.has(agent) ? 'done' : 'idle';
    else if (agent === crew.active) out[agent] = 'working';
    else if (last && agent === last.from) out[agent] = 'speaking';
    else out[agent] = touched.has(agent) ? 'done' : 'idle';
  }
  return out;
}

/** Each pair of agents that has handed work, once, in the order first used. */
function wires(handoffs: readonly CrewHandoff[]): Array<{ from: CrewAgent; to: CrewAgent }> {
  const seen = new Set<string>();
  const out: Array<{ from: CrewAgent; to: CrewAgent }> = [];
  for (const h of handoffs) {
    const key = `${h.from}>${h.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from: h.from, to: h.to });
  }
  return out;
}

export function AgentCrewPanel({ crew }: { crew: AgentCrew }) {
  const mood = moods(crew);
  const last = crew.handoffs.at(-1) ?? null;
  const line = crew.done ? 'The answer is back with VCFO' : `${crewName(crew.active)}: ${DOING[crew.active]}`;
  const touched = new Set(crew.handoffs.flatMap((h) => [h.from, h.to]));
  return (
    <section data-testid="ask-agent-crew" aria-label="Agents at work" className="acp space-y-2 rounded-md bg-surface-sunken px-3 py-2 text-[12.5px] text-ink">
      <p className="flex items-center gap-2 font-medium">
        <span className={cn('h-1.5 w-1.5 flex-none rounded-[2px] bg-brand', !crew.done && 'animate-pulse')} aria-hidden />
        <span className="min-w-0 flex-1 truncate" data-testid="ask-agent-crew-line">
          {line}
        </span>
      </p>
      <div className="acp-stage" aria-hidden>
        <svg className="acp-wires" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" focusable="false">
          {wires(crew.handoffs).map(({ from, to }) => {
            const live = !crew.done && last?.from === from && last?.to === to;
            return (
              <path
                key={`${from}>${to}`}
                d={wirePath(from, to)}
                className={cn('acp-wire', live && 'acp-wire-live')}
                data-wire={`${from}>${to}`}
                style={{ stroke: agentAccent(to) }}
              />
            );
          })}
          {last && !crew.done ? (
            // Keyed by the hand-off, so each new one flies afresh along its wire.
            <g key={crew.handoffs.length} className="acp-packet" data-testid="ask-agent-crew-packet">
              <animateMotion dur="1.1s" fill="freeze" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.55 1" path={wirePath(last.from, last.to)} />
              <rect x={-packetWidth(last.label) / 2} y={-22} width={packetWidth(last.label)} height={44} rx={22} style={{ fill: agentAccent(last.to) }} />
              <text x={0} y={10} textAnchor="middle" className="acp-packet-text">
                {last.label}
              </text>
            </g>
          ) : null}
        </svg>
        {(CREW as CrewAgent[]).map((agent) => {
          const [x, y] = POS[agent];
          const state = mood[agent];
          return (
            <div
              key={agent}
              className={cn('acp-node', agent === crew.active && !crew.done && 'acp-node-active', !touched.has(agent) && agent !== 'vcfo' && 'acp-node-dim')}
              data-agent={agent}
              data-mood={state}
              style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, ['--acp-glow' as string]: agentAccent(agent) }}
            >
              <AgentBot kind={agent} size={34} state={state === 'working' ? 'working' : 'idle'} mascotState={state} />
              <span className="acp-name" style={{ color: agentAccent(agent) }}>
                {crewName(agent)}
              </span>
            </div>
          );
        })}
      </div>
      {crew.handoffs.length > 0 ? (
        <ol className="space-y-1" aria-live="polite" data-testid="ask-agent-crew-log">
          {crew.handoffs.slice(-LOG_SHOWN).map((h, i) => (
            <li key={`${h.turn}-${i}-${h.from}-${h.to}`} className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-muted">
              <span className="acp-chip" style={{ color: agentAccent(h.from), borderColor: agentAccent(h.from) }}>
                {crewName(h.from)}
              </span>
              <span className="min-w-0 truncate">
                hands {h.label} to <span style={{ color: agentAccent(h.to) }}>{crewName(h.to)}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
