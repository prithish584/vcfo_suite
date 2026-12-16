'use client';

import { useState } from 'react';
import { ConnectorLogo, logoOfSource } from '@/components/connections/ConnectorLogo';
import { FETCH_SOURCE_LABEL, fetchTrailText, type FetchSource, type FetchStep, type FetchTrail } from '@/lib/ask/fetch-trail';
import { cn } from '@/lib/utils';
import './fetch-diagram.css';

/**
 * THE FETCH DIAGRAM (owner, 16 Dec 2026: "whenever there is data being fetched from SharePoint or
 * ... Outlook ... I want to show the diagrams ... like how the data is being pulled"). Each place
 * Ask VCFO read from is a tile with its logo on the left. A line runs from each tile into the VCFO
 * hub on the right. While a source is being read, a brand dot runs along its line and the hub glows.
 *
 * It shows counts and place names only ("3 files", "ABC Ltd"), never file text, mail subjects or
 * search words: the trail is built by code from tool results, never by the model.
 *
 * Built for the chat's narrow column. Kept on the answer once the work ends, settled and foldable.
 * Reduced motion stops the dot and the glow.
 */

/** Height of one source row, in pixels. The lines are drawn from these fixed centres. */
const ROW = 46;
/** Space between rows. */
const GAP = 6;
/** Width of the band the lines are drawn in. */
const BAND = 64;
/** At most this many sources show before "and n more". */
const SOURCES_SHOWN = 6;

export type SourceState = 'reading' | 'done' | 'failed';

export interface SourceNode {
  source: FetchSource;
  state: SourceState;
  /** "Searched 3 files · Read 1 file" (two parts at most, then "+n more"). */
  summary: string;
  /** The first place read, such as "ABC Ltd" or "Your mailbox". */
  place: string | null;
}

const VERB: Record<FetchStep['action'], string> = { searched: 'Searched', read: 'Read', listed: 'Listed', checked: 'Checked' };

function stepWords(step: FetchStep): string {
  if (step.status === 'reading') return 'Reading…';
  if (step.status === 'failed') return step.note ?? 'Could not read';
  return step.what ? `${VERB[step.action]} ${step.what}` : VERB[step.action];
}

/** One node per source, in the order Ask VCFO first went to it. */
export function sourceNodes(trail: FetchTrail): SourceNode[] {
  const order: FetchSource[] = [];
  const bySource = new Map<FetchSource, FetchStep[]>();
  for (const step of trail.steps) {
    if (!bySource.has(step.source)) {
      bySource.set(step.source, []);
      order.push(step.source);
    }
    bySource.get(step.source)!.push(step);
  }
  return order.map((source) => {
    const steps = bySource.get(source)!;
    const state: SourceState = steps.some((s) => s.status === 'reading') ? 'reading' : steps.every((s) => s.status === 'failed') ? 'failed' : 'done';
    const words = [...new Set(steps.map(stepWords))];
    const shown = words.slice(0, 2);
    const more = words.length - shown.length;
    const summary = more > 0 ? `${shown.join(' · ')} · +${more} more` : shown.join(' · ');
    const place = steps.find((s) => s.place)?.place ?? null;
    return { source, state, summary, place };
  });
}

/** The y of a row's centre in the line band. */
function rowY(i: number): number {
  return i * (ROW + GAP) + ROW / 2;
}

/** A soft S-curve from a source row to the hub. */
export function linkPath(fromY: number, toY: number, width = BAND): string {
  const mid = width / 2;
  return `M 4 ${fromY} C ${mid} ${fromY}, ${mid} ${toY}, ${width - 2} ${toY}`;
}

function StateDot({ state }: { state: SourceState }) {
  if (state === 'failed') {
    return (
      <span className="flex-none text-[11px] leading-none text-ink-muted" aria-hidden>
        ⚠
      </span>
    );
  }
  return <span className={cn('h-1.5 w-1.5 flex-none rounded-full', state === 'reading' ? 'fdg-dot-live bg-brand' : 'bg-positive')} aria-hidden />;
}

/**
 * `settled` marks a diagram kept on an answer: it never animates and it can be folded.
 */
export function FetchDiagram({ trail, settled = false }: { trail: FetchTrail; settled?: boolean }) {
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const nodes = sourceNodes(trail);
  if (nodes.length === 0) return null;
  const done = settled || Boolean(trail.done);
  const live = !done && nodes.some((n) => n.state === 'reading');
  const shown = all ? nodes : nodes.slice(0, SOURCES_SHOWN);
  const hidden = nodes.length - shown.length;
  const height = shown.length * ROW + (shown.length - 1) * GAP;
  const hubY = height / 2;
  const count = nodes.length;
  const headline = done ? 'Where the answer came from' : 'Fetching data';

  return (
    <section
      data-testid="ask-fetch-diagram"
      data-live={live ? 'true' : 'false'}
      aria-label="Where Ask VCFO read from"
      className="overflow-hidden rounded-lg border border-line bg-surface-raised text-[12.5px] text-ink"
    >
      <header className="flex items-center gap-2 px-3 py-2">
        <span className={cn('h-2 w-2 flex-none rounded-full', live ? 'fdg-dot-live bg-brand' : 'bg-positive')} aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium">{headline}</span>
        <span className="flex-none text-[11.5px] tabular-nums text-ink-muted">
          {count} {count === 1 ? 'source' : 'sources'}
        </span>
        {done ? (
          <button
            type="button"
            className="flex-none rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-ink-muted hover:bg-surface-sunken hover:text-ink"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? 'Hide' : 'Show'}
          </button>
        ) : null}
      </header>
      <p className="sr-only" data-testid="ask-fetch-diagram-text">
        {fetchTrailText(trail)}
      </p>
      {open ? (
        <div className="border-t border-line-soft px-3 py-3">
          <div className="flex items-stretch" aria-hidden>
            <ul className="grid min-w-0 flex-1" style={{ rowGap: GAP }}>
              {shown.map((node) => (
                <li
                  key={node.source}
                  data-source={node.source}
                  data-state={node.state}
                  title={node.state === 'failed' ? node.summary : undefined}
                  className={cn('flex items-center gap-2 rounded-md border border-line-soft bg-surface px-2', node.state === 'failed' && 'opacity-70')}
                  style={{ height: ROW }}
                >
                  <ConnectorLogo id={logoOfSource(node.source)} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[12.5px] font-medium text-ink">{FETCH_SOURCE_LABEL[node.source]}</span>
                      <StateDot state={node.state} />
                    </span>
                    <span className="block truncate text-[11.5px] text-ink-muted">
                      {node.summary}
                      {node.place ? ` · ${node.place}` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <svg width={BAND} height={height} viewBox={`0 0 ${BAND} ${height}`} className="flex-none overflow-visible" focusable="false">
              {shown.map((node, i) => {
                const d = linkPath(rowY(i), hubY);
                return (
                  <g key={node.source} data-link={node.source}>
                    <path d={d} className={cn('fdg-line', node.state === 'failed' ? 'fdg-line-failed' : node.state === 'reading' && !done ? 'fdg-line-live' : 'fdg-line-done')} />
                    {node.state === 'reading' && !done ? <circle r={3.5} className="fdg-flow" style={{ offsetPath: `path('${d}')` }} /> : null}
                    <circle cx={4} cy={rowY(i)} r={3} className={cn('fdg-end', node.state === 'failed' ? 'fdg-end-failed' : node.state === 'reading' && !done ? 'fdg-end-live' : 'fdg-end-done')} />
                  </g>
                );
              })}
            </svg>
            <div className="flex flex-none flex-col items-center justify-center gap-1" style={{ height, minWidth: 64 }}>
              <span className={cn('fdg-hub rounded-lg', live && 'fdg-hub-live')}>
                <ConnectorLogo id="app" size={40} />
              </span>
              <span className="text-[11px] font-medium text-ink">Ask VCFO</span>
              <span className="text-[10.5px] text-ink-muted">{done ? 'Answered' : 'Reading'}</span>
            </div>
          </div>
          {hidden > 0 ? (
            <button type="button" className="mt-2 text-[11.5px] font-medium text-ink-muted hover:text-ink" onClick={() => setAll(true)}>
              Show {hidden} more {hidden === 1 ? 'source' : 'sources'}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
