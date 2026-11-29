'use client';

import { useState } from 'react';
import type { BlockOf } from '@/data/ask/blocks';
import { Chip } from '@/components/ui/spectrum-chip';
import { PhaseBar, StepLink, StepMark } from '@/components/ui/step-track';
import { AgentRunControls } from './AgentRunControls';
import { BLOCK_FRAME, OpenLink, chipTone, stepMark } from './shared';

/**
 * One agent run: who it is for, how far it is, what it waits for and its steps in order. A block drawn
 * from a real run (`runId`) also shows that run's controls, and redraws from the run after a press.
 * The agent's name is a plain heading, never a `Tag`, so "GSTR-3B Agent" shows in full and not as the
 * area pill "GST".
 */
export function AgentRunBlock({ block: drawn }: { block: BlockOf<'agentRun'> }) {
  const [block, setBlock] = useState(drawn);
  const pct = block.progress === undefined ? undefined : Math.round(block.progress * 100);
  const last = block.steps.length - 1;
  return (
    <section className={`${BLOCK_FRAME} divide-y divide-line`} aria-label={block.agent}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2.5">
        <div className="min-w-0 flex-1 basis-[160px]">
          <h4 className="text-[14px] font-medium leading-snug text-ink">{block.agent}</h4>
          {block.company ? <p className="truncate text-[12px] text-ink-muted">{block.company}</p> : null}
        </div>
        <Chip tone={chipTone(block.tone)} note={false}>
          {block.status}
        </Chip>
      </div>
      {pct !== undefined || block.waitingFor ? (
        <div className="space-y-1.5 px-3 py-2.5">
          {pct !== undefined ? (
            <div className="flex items-center gap-2">
              <PhaseBar done={[pct]} totals={[100]} names={['Progress']} stuck={block.tone === 'bad'} className="flex-1" />
              <span className="flex-none text-[12px] font-medium tabular-nums text-ink-2">{pct}%</span>
            </div>
          ) : null}
          {block.waitingFor ? (
            <p className="text-[13px] leading-relaxed text-ink">
              <span className="text-[12px] font-medium text-ink-muted">Waiting for </span>
              {block.waitingFor}
            </p>
          ) : null}
        </div>
      ) : null}
      {block.steps.length > 0 ? (
        <ol className="px-3 py-1.5">
          {block.steps.map((step, i) => {
            const mark = stepMark(step.state);
            const above = i > 0 ? block.steps[i - 1].state : undefined;
            return (
              <li key={`${i}-${step.label}`} className="relative flex items-start gap-2.5 py-1.5">
                {/* The mark is 20px and starts 6px down, so its centre is 10px in and 16px down. */}
                <StepLink x={10} y={16} up={i > 0 && (above === 'done' ? 'done' : 'todo')} down={i < last && (step.state === 'done' ? 'done' : 'todo')} />
                <StepMark state={mark.state} tone={mark.tone} size={20} label={mark.word} />
                <span className="min-w-0 flex-1 pt-px text-[13px] leading-snug text-ink">{step.label}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
      {/* Kept while the run had controls when drawn, so the answer to the last press stays shown after it ends. */}
      {block.runId && (block.controls?.length || drawn.controls?.length) ? (
        <div className="px-3 py-2">
          <AgentRunControls runId={block.runId} controls={block.controls ?? []} agent={block.agent} onChange={setBlock} />
        </div>
      ) : null}
      {block.href ? (
        <div className="flex justify-end px-3 py-2">
          <OpenLink href={block.href} label={`Open run ${block.agent}`}>
            Open run
          </OpenLink>
        </div>
      ) : null}
    </section>
  );
}
