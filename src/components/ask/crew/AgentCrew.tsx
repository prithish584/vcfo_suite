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
 *   - a crew rail: the six robots in one row, the one holding the work lifted and lit, and a
 *     packet that slides along the rail from the agent that handed to the one that took it,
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

/** Where an agent stands on the rail, as a percent of its width (VCFO first, Reporter last). */
export function railPercent(agent: CrewAgent): number {
  const i = (CREW as CrewAgent[]).indexOf(agent);
  return ((i + 0.5) / CREW.length) * 100;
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
          <div className="acp-rail" aria-hidden>
            <span className="acp-rail-line" />
            {last && !still ? (
              // Keyed by the hand-off, so each new one slides afresh from the giver to the taker.
              <span
                key={crew.handoffs.length}
                className="acp-packet"
                data-testid="ask-agent-crew-packet"
                style={{
                  ['--acp-from' as string]: `${railPercent(last.from)}%`,
                  ['--acp-to' as string]: `${railPercent(last.to)}%`,
                  ['--acp-tint' as string]: agentAccent(last.to),
                }}
              >
                {last.label}
              </span>
            ) : null}
            {(CREW as CrewAgent[]).map((agent) => {
              const state = mood[agent];
              const active = agent === crew.active && !still;
              return (
                <div
                  key={agent}
                  className={cn('acp-node', active && 'acp-node-active', !touched.has(agent) && 'acp-node-dim')}
                  data-agent={agent}
                  data-mood={state}
                  style={{ left: `${railPercent(agent)}%`, ['--acp-glow' as string]: agentAccent(agent) }}
                >
                  <span className="acp-bot">
                    <AgentBot kind={agent} size={30} state={state === 'working' ? 'working' : 'idle'} mascotState={state} />
                  </span>
                  <span className="acp-name">{crewName(agent)}</span>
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
