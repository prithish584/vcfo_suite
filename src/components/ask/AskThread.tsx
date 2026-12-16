'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { PREVIEW_CLIENT_LINE } from '@/lib/ask/preview';
import { AskAnswerCard } from './AskAnswerCard';
import { AskChangesetCard } from './AskChangesetCard';
import { AskGstCard } from './gst/AskGstCard';
import { PlanCard } from './PlanCard';
import { ConnectPrompt } from './ConnectPrompt';
import { AskPreviewPicker } from './AskPreviewPicker';
import { AskHandoffForm } from './AskHandoffForm';
import { useApp } from '@/context/AppContext';
import { useAskOptional, type ThreadItem } from './ask-context';
import { AskAvatar, AskUserBubble } from './AskUserBubble';
import { DropProgress } from './drop/DropProgress';
import { AgentCrewPanel } from './crew/AgentCrew';
import { FetchDiagram } from './fetch/FetchDiagram';
import type { AgentCrew } from '@/lib/ask/agent/crew';
import { DropRunCards } from './drop/DropRunCards';
import { FillRail } from './fill/FillRail';
import { useFillState } from './fill/fill-store';
import { selectionThreadText } from './copy-text';

/** An answer row: the VCFO mark, then the answer (owner item F2). */
function AnswerRow({ children }: { children: ReactNode }) {
  return (
    <div data-copy-role="VCFO" className="flex items-start gap-2">
      <AskAvatar />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Message list + progress label (U2), announced politely to screen readers. Spectrum look from the prototype AskThread. */
export function AskThread() {
  const ask = useAskOptional();
  const { user } = useApp();
  const endRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fill = useFillState();
  // A drag over several messages copies them in order with who said each, as Copy chat does.
  // Copies inside the composer or any field keep the browser's own behaviour.
  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      const root = rootRef.current;
      const target = e.target as HTMLElement | null;
      if (!root || !e.clipboardData || target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const text = selectionThreadText(root, document.getSelection());
      if (!text) return;
      e.clipboardData.setData('text/plain', text);
      e.preventDefault();
    };
    document.addEventListener('copy', onCopy);
    return () => document.removeEventListener('copy', onCopy);
  }, []);
  const count = ask?.thread.length ?? 0;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [count, ask?.status, ask?.handoffDraft, ask?.activeRunId, ask?.crew?.handoffs.length, ask?.run?.crew?.handoffs.length, ask?.fetches?.steps.length, ask?.run?.fetches?.steps.length, fill?.runId, fill?.phase]);
  if (!ask) return null;
  const staff = ask.shell !== 'client';
  // The agents panel (owner, 14 Dec 2026: "it should be there"). While the work runs it shows live
  // under the thread: the polled run's crew for a background run (the stream's until the first poll
  // lands), the stream's while the chat answers. Once the answer is in, the answer carries its own
  // crew and the panel stays on that message, so it never vanishes when the work ends.
  const lastItem = ask.thread.at(-1);
  const answered = lastItem?.kind === 'assistant' && Boolean(lastItem.answer.crew);
  const crew = !staff ? null : ask.activeRunId ? (ask.run?.crew ?? ask.crew ?? null) : ask.busy && !answered ? (ask.crew ?? null) : null;
  // One run's panel shows once: a message's crew hides while that run works live, and an earlier
  // message's crew hides when a later message carries the same run's crew (a plan, then its result).
  const shownCrew = messageCrews(ask.thread, crew);
  // The fetch diagram (owner, 16 Dec 2026): where Ask VCFO is reading from, live while it works,
  // then kept on the answer. Staff only, like the crew.
  const answeredFetches = lastItem?.kind === 'assistant' && Boolean(lastItem.answer.fetches);
  const liveFetches = !staff ? null : ask.activeRunId ? (ask.run?.fetches ?? ask.fetches ?? null) : ask.busy && !answeredFetches ? (ask.fetches ?? null) : null;

  let lastQuestion = '';
  return (
    <div ref={rootRef} data-ask-thread className="grid gap-3">
      {ask.thread.map((item) => {
        if (item.kind === 'user') {
          lastQuestion = item.text;
          return <AskUserBubble key={item.id} text={item.text} initials={user?.initials} />;
        }
        if (item.kind === 'error') {
          return (
            <p key={item.id} role="alert" data-copy-role="Error" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
              {item.text}
            </p>
          );
        }
        if (item.kind === 'changeset') {
          return (
            <AnswerRow key={item.id}>
              <AskChangesetCard changesetId={item.changesetId} />
            </AnswerRow>
          );
        }
        if (item.answer.line === PREVIEW_CLIENT_LINE && ask.shell === 'super') {
          return (
            <AnswerRow key={item.id}>
              <div className="space-y-2">
                <p className="text-[13px] text-ink">{item.answer.line}</p>
                <AskPreviewPicker />
              </div>
            </AnswerRow>
          );
        }
        const itemCrew = staff ? shownCrew.get(item.id) : undefined;
        // A run's diagram shows once, on the same message as its crew (hidden with it while the run is live).
        const itemFetches = staff && item.answer.fetches && item.answer.fetches.steps.length > 0 && !(item.answer.crew && !itemCrew) ? item.answer.fetches : undefined;
        return (
          <AnswerRow key={item.id}>
            {itemCrew ? (
              <div className="mb-2">
                <AgentCrewPanel crew={itemCrew} settled />
              </div>
            ) : null}
            {itemFetches ? (
              <div className="mb-2">
                <FetchDiagram trail={itemFetches} settled />
              </div>
            ) : null}
            <AskAnswerCard answer={item.answer} messageId={item.messageId} lastQuestion={lastQuestion} />
            {item.answer.changesetId || item.answer.unplaced?.length ? (
              <div className="mt-2 grid gap-2">
                {item.answer.changesetId ? <AskChangesetCard changesetId={item.answer.changesetId} /> : null}
                {item.answer.unplaced?.length ? <UnplacedLines lines={item.answer.unplaced} /> : null}
              </div>
            ) : null}
            {item.answer.gst && ask.shell !== 'client' ? <AskGstCard gst={item.answer.gst} /> : null}
            {item.answer.plan && item.answer.runId && ask.shell !== 'client' ? <PlanCard runId={item.answer.runId} plan={item.answer.plan} /> : null}
            {item.answer.connect && ask.shell !== 'client' && user?.role ? <ConnectPrompt connector={item.answer.connect.connector} userRole={user.role} /> : null}
            {item.answer.runId && ask.shell !== 'client' ? <DropRunCards runId={item.answer.runId} shownChangesetId={item.answer.changesetId} /> : null}
          </AnswerRow>
        );
      })}
      {crew && crew.handoffs.length > 0 ? (
        <AnswerRow>
          <AgentCrewPanel crew={crew} />
        </AnswerRow>
      ) : null}
      {liveFetches && liveFetches.steps.length > 0 ? (
        <AnswerRow>
          <FetchDiagram trail={liveFetches} />
        </AnswerRow>
      ) : null}
      {ask.activeRunId && ask.run ? (
        <AnswerRow>
          <DropProgress run={ask.run} />
        </AnswerRow>
      ) : null}
      {ask.shell !== 'client' && fill ? (
        <AnswerRow>
          <FillRail />
        </AnswerRow>
      ) : null}
      <div aria-live="polite" className="min-h-[1.25rem]">
        {ask.busy || (ask.activeRunId && !ask.run) ? (
          <p className="flex items-center gap-2 rounded-md bg-surface-sunken px-3 py-2 text-[12.5px] font-medium text-ink">
            <span className="h-1.5 w-1.5 flex-none animate-pulse rounded-[2px] bg-brand" aria-hidden />
            {ask.status ?? 'Working…'}
          </p>
        ) : null}
      </div>
      <AskHandoffForm key={ask.handoffDraft ?? 'none'} />
      <div ref={endRef} />
    </div>
  );
}

/** The first hand-off's time: the same for every crew of one run, so it tells one run's panels apart. */
function runKey(crew: AgentCrew): string | null {
  return crew.handoffs[0]?.at ?? null;
}

/** The crew each answer shows on its message, with repeats of one run (and the live one) left out. */
export function messageCrews(thread: readonly ThreadItem[], live: AgentCrew | null): Map<string, AgentCrew> {
  const out = new Map<string, AgentCrew>();
  const seen = new Set<string>();
  const liveKey = live ? runKey(live) : null;
  if (liveKey) seen.add(liveKey);
  for (let i = thread.length - 1; i >= 0; i -= 1) {
    const item = thread[i];
    if (item?.kind !== 'assistant' || !item.answer.crew || item.answer.crew.handoffs.length === 0) continue;
    const key = runKey(item.answer.crew);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.set(item.id, item.answer.crew);
  }
  return out;
}

/** The lines of a paste or a file that fit no field: shown with the card, never dropped without a word. */
function UnplacedLines({ lines }: { lines: string[] }) {
  return (
    <section aria-label="I could not place this" className="rounded-lg border border-line bg-surface-raised px-3 py-2.5 text-[12.5px]">
      <p className="font-medium text-ink">I could not place this</p>
      <ul className="mt-1 grid gap-0.5">
        {lines.map((text) => (
          <li key={text} className="break-words text-ink-2">
            {text}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-ink-muted">Say where it goes, or type it on the right step.</p>
    </section>
  );
}
