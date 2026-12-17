'use client';

import { useState } from 'react';
import { AgentBot } from '@/components/card-agent/AgentBot';
import type { MascotState } from '@/components/agents/mascot/AgentMascot';
import { CREW, DOING, type AgentCrew, type CrewAgent, type CrewHandoff } from '@/lib/ask/agent/crew';
import { AGENT_KINDS, agentAccent } from '@/lib/card-agents/agent-kinds';
import { cn } from '@/lib/utils';
import './agent-crew.css';

/**
 * THE AGENT CREW PANEL (owner, 13 Dec 2026: "there should be animations... a flow of what's
 * happening, the communication between them"; 14 Dec 2026: "it should be there" and "make it
 * look beautiful"). Ask VCFO's work shown as its six agents handing the work to each other.
 *
 * Built for the chat's narrow column (about 380 to 480 px), after the patterns of Perplexity's
 * steps, GitHub Actions' job list and Copilot Studio's activity map:
 *
 *   - a header with the state, how many agents helped and the time the work has taken,
 *   - a crew tree (owner, 16 Dec 2026: "it should be in hierarchy"): VCFO alone on top as the
 *     lead, the five agents hanging under it. Each agent shows its own state: done (a check),
 *     working (lit, its wire flowing) or idle (dimmed, its wire dashed, so it never reads as the
 *     next step). A packet rides the wires between VCFO and the agent that gave or took the work,
 *     since every hand-off goes through VCFO (hub and spoke),
 *   - a step list: one row per hand-off, a coloured dot on a left rail, who handed what to whom,
 *     and when (seconds from the start). The newest row pulses while the work runs.
 *
 * When the answer is back the panel stays on the message, settled (no packet, no pulse), and the
 * person can fold it with one button. Reduced motion stops the packet and the pulse.
 */

/** How many steps show before "Show earlier steps". */
const STEPS_SHOWN = 6;

/** The short name of a crew agent ("Intake"). */
export function crewName(agent: CrewAgent): string {
  return AGENT_KINDS[agent].name.replace(/ Agent$/, '');
}

/** The five agents under VCFO, left to right. */
export const BRANCHES = (CREW as CrewAgent[]).filter((a) => a !== 'vcfo');

/** Where an agent sits across the tree, as a percent of its width (VCFO in the middle, on top). */
export function branchPercent(agent: CrewAgent): number {
  if (agent === 'vcfo') return 50;
  const i = BRANCHES.indexOf(agent);
  return ((i + 0.5) / BRANCHES.length) * 100;
}

/** Where things sit down the tree, in px: VCFO's centre, the bar the agents hang from, an agent's centre. */
const HUB_Y = 22;
const BUS_Y = 46;
const BRANCH_Y = 72;

/** What one place in the tree shows: done, working now, waiting on the person, idle (never touched), or leading. */
export type NodeState = 'done' | 'working' | 'waiting' | 'idle' | 'leading';

const STATE_TEXT: Record<NodeState, string> = { done: 'Done', working: 'Working', waiting: 'Waiting', idle: 'Idle', leading: 'Lead' };

/** The state of each place in the tree. VCFO leads while an agent works, and plans when it holds the work. */
export function nodeStates(crew: AgentCrew, paused = false): Record<CrewAgent, NodeState> {
  const touched = touchedBy(crew);
  const out = {} as Record<CrewAgent, NodeState>;
  for (const agent of CREW as CrewAgent[]) {
    if (crew.done) out[agent] = agent === 'vcfo' || touched.has(agent) ? 'done' : 'idle';
    else if (agent === crew.active) out[agent] = paused ? 'waiting' : 'working';
    else if (agent === 'vcfo') out[agent] = 'leading';
    else out[agent] = touched.has(agent) ? 'done' : 'idle';
  }
  return out;
}

/** "14s" under a minute, "1:05" from a minute up. */
export function spanText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Seconds from the first hand-off to `at` (0 when either time is unreadable). */
function since(start: string | undefined, at: string): number {
  const a = start ? Date.parse(start) : NaN;
  const b = Date.parse(at);
  return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / 1000 : 0;
}

function touchedBy(crew: AgentCrew): Set<CrewAgent> {
  const touched = new Set<CrewAgent>(['vcfo']);
  for (const h of crew.handoffs) {
    touched.add(h.from);
    touched.add(h.to);
  }
  return touched;
}

/** The mood of each agent: the holder works, the one that just handed off speaks, the rest are done or waiting. */
function moods(crew: AgentCrew, paused = false): Record<CrewAgent, MascotState> {
  const touched = touchedBy(crew);
  const last = crew.handoffs.at(-1);
  const out = {} as Record<CrewAgent, MascotState>;
  for (const agent of CREW as CrewAgent[]) {
    if (crew.done) out[agent] = touched.has(agent) ? 'done' : 'idle';
    else if (agent === crew.active) out[agent] = paused ? 'idle' : 'working';
    else if (last && agent === last.from) out[agent] = 'speaking';
    else out[agent] = touched.has(agent) ? 'done' : 'idle';
  }
  return out;
}

/**
 * `settled` marks a panel kept on a message: it never animates, even when the run stopped part way
 * (a plan or a card waiting on the person), and it can be folded.
 */
export function AgentCrewPanel({ crew, settled = false }: { crew: AgentCrew; settled?: boolean }) {
  const [open, setOpen] = useState(true);
  // Live means the agents are working now; a settled panel that stopped part way reads as paused.
  const paused = settled && !crew.done;
  const still = Boolean(crew.done) || paused;
  const [all, setAll] = useState(false);
  const mood = moods(crew, paused);
  const states = nodeStates(crew, paused);
  const touched = touchedBy(crew);
  const last: CrewHandoff | null = crew.handoffs.at(-1) ?? null;
  const start = crew.handoffs[0]?.at;
  const took = last ? spanText(since(start, last.at)) : null;
  const helpers = [...touched].filter((a) => a !== 'vcfo').length;
  const line = crew.done ? 'The answer is back with VCFO' : paused ? `Paused with ${crewName(crew.active)}: waiting for you` : `${crewName(crew.active)}: ${DOING[crew.active]}`;
  const steps = all ? crew.handoffs : crew.handoffs.slice(-STEPS_SHOWN);
  const hidden = crew.handoffs.length - steps.length;

  return (
    <section
      data-testid="ask-agent-crew"
      data-done={crew.done ? 'true' : 'false'}
      data-settled={still ? 'true' : 'false'}
      aria-label="Agents at work"
      className="acp overflow-hidden rounded-lg border border-line bg-surface-raised text-[12.5px] text-ink"
    >
      <header className="flex items-center gap-2 px-3 py-2">
        <span className={cn('acp-state', crew.done ? 'acp-state-done' : paused ? 'acp-state-paused' : 'acp-state-live')} aria-hidden>
          {crew.done ? (
            <svg viewBox="0 0 12 12" width="10" height="10" focusable="false">
              <path d="M2.5 6.2 5 8.6 9.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : null}
        </span>
        <span className="min-w-0 flex-1 truncate font-medium" data-testid="ask-agent-crew-line">
          {line}
        </span>
        <span className="flex-none text-[11.5px] tabular-nums text-ink-muted" data-testid="ask-agent-crew-meta">
          {helpers} {helpers === 1 ? 'agent' : 'agents'}
          {took ? ` · ${took}` : ''}
        </span>
        {still ? (
          <button
            type="button"
            className="flex-none rounded-md px-1.5 text-[11.5px] font-medium text-ink-muted hover:bg-surface-sunken hover:text-ink"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? 'Hide' : 'Show'}
          </button>
        ) : null}
      </header>

      {open ? (
        <>
          <div className="acp-tree" data-testid="ask-agent-crew-tree" style={{ ['--acp-hub-y' as string]: `${HUB_Y}px`, ['--acp-bus-y' as string]: `${BUS_Y}px`, ['--acp-branch-y' as string]: `${BRANCH_Y}px` }}>
            <p className="sr-only">
              VCFO leads. {BRANCHES.map((a) => `${crewName(a)}: ${STATE_TEXT[states[a]].toLowerCase()}`).join(', ')}.
            </p>
            <svg className="acp-wires" aria-hidden focusable="false" preserveAspectRatio="none" viewBox={`0 0 100 ${BRANCH_Y}`}>
              <line className={cn('acp-wire', 'acp-wire-trunk', !still && 'acp-wire-on')} x1="50" y1={HUB_Y + 15} x2="50" y2={BUS_Y} />
              <line className="acp-wire acp-wire-bus" x1={branchPercent(BRANCHES[0]!)} y1={BUS_Y} x2={branchPercent(BRANCHES.at(-1)!)} y2={BUS_Y} />
              {BRANCHES.map((agent) => (
                <line
                  key={agent}
                  data-wire={agent}
                  className={cn('acp-wire', `acp-wire-${states[agent]}`)}
                  style={{ ['--acp-glow' as string]: agentAccent(agent) }}
                  x1={branchPercent(agent)}
                  y1={BUS_Y}
                  x2={branchPercent(agent)}
                  y2={BRANCH_Y - 15}
                />
              ))}
            </svg>
            {last && !still ? (
              // Keyed by the hand-off, so each new one rides afresh from the giver to the taker, through the bar.
              <span
                key={crew.handoffs.length}
                className="acp-packet"
                data-testid="ask-agent-crew-packet"
                aria-hidden
                style={{
                  ['--acp-from-x' as string]: `${branchPercent(last.from)}%`,
                  ['--acp-from-y' as string]: `${last.from === 'vcfo' ? HUB_Y : BRANCH_Y}px`,
                  ['--acp-to-x' as string]: `${branchPercent(last.to)}%`,
                  ['--acp-to-y' as string]: `${last.to === 'vcfo' ? HUB_Y : BRANCH_Y}px`,
                  ['--acp-tint' as string]: agentAccent(last.to),
                }}
              >
                {last.label}
              </span>
            ) : null}
            {(CREW as CrewAgent[]).map((agent) => {
              const state = states[agent];
              const hub = agent === 'vcfo';
              return (
                <div
                  key={agent}
                  aria-hidden
                  className={cn('acp-node', hub ? 'acp-hub' : 'acp-branch', `acp-node-${state}`, agent === crew.active && !still && 'acp-node-active')}
                  data-agent={agent}
                  data-mood={mood[agent]}
                  data-state={state}
                  style={{ left: `${branchPercent(agent)}%`, ['--acp-glow' as string]: agentAccent(agent) }}
                >
                  <span className="acp-bot">
                    <AgentBot kind={agent} size={hub ? 30 : 28} state={mood[agent] === 'working' ? 'working' : 'idle'} mascotState={mood[agent]} />
                    {state === 'done' ? (
                      <span className="acp-badge acp-badge-done">
                        <svg viewBox="0 0 12 12" width="8" height="8" focusable="false">
                          <path d="M2.5 6.2 5 8.6 9.6 3.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    ) : state === 'working' || state === 'waiting' ? (
                      <span className={cn('acp-badge', `acp-badge-${state}`)} />
                    ) : null}
                  </span>
                  <span className="acp-label">
                    <span className="acp-name">{crewName(agent)}</span>
                    <span className="acp-sub">{STATE_TEXT[state]}</span>
                  </span>
                </div>
              );
            })}
          </div>

          {crew.handoffs.length > 0 ? (
            <ol className="acp-steps px-3 pb-2.5 pt-1.5" aria-live="polite" data-testid="ask-agent-crew-log">
              {hidden > 0 ? (
                <li className="acp-step acp-step-more">
                  <button type="button" className="text-[11.5px] font-medium text-brand-text hover:underline" onClick={() => setAll(true)}>
                    Show {hidden} earlier {hidden === 1 ? 'step' : 'steps'}
                  </button>
                </li>
              ) : null}
              {steps.map((h, i) => {
                const newest = i === steps.length - 1 && !still;
                return (
                  <li
                    key={`${h.turn}-${hidden + i}-${h.from}-${h.to}`}
                    className={cn('acp-step', newest && 'acp-step-live')}
                    style={{ ['--acp-dot' as string]: agentAccent(h.to) }}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <b className="font-semibold" style={{ color: agentAccent(h.from) }}>
                        {crewName(h.from)}
                      </b>
                      <span className="text-ink-muted"> hands {h.label} to </span>
                      <b className="font-semibold" style={{ color: agentAccent(h.to) }}>
                        {crewName(h.to)}
                      </b>
                    </span>
                    <span className="flex-none text-[11px] tabular-nums text-ink-faint">{spanText(since(start, h.at))}</span>
                  </li>
                );
              })}
            </ol>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
