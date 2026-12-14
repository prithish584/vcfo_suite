'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { m } from 'framer-motion';
import { Check, Loader2, MinusCircle, ShieldAlert, Square, X } from 'lucide-react';
import { postScreenReport } from '@/hooks/ask/ask-api';
import type { ScreenBatchView } from '@/lib/navigator/types';
import { useAskOptional } from '../ask-context';
import { prefersReducedMotion } from '../fill/type-into';
import { centreOf, sleep } from './act';
import { askPerson, navigatorStore, useNavigatorState, type NavRailStep } from './navigator-store';
import { runBatch, stepText } from './run-batch';

/**
 * The in-app navigator on the person's screen (docs/context/notes/ask-navigator.md). The run poll
 * carries a batch of screen steps; this player carries them out once, with a cursor that moves to
 * each control and a rail that lists the steps, then sends what happened back to the run.
 *
 * The person stays in charge: Stop ends the run, and a click that saves, sends or approves waits for
 * their Allow. Submitting, filing, paying, signing, deleting and role changes are never pressed.
 * The rail and cursor carry `data-navigator-ignore`, so the agent never reads or clicks them.
 */

/** Batches already carried out in this tab, so a re-render or a remount never runs one twice. */
const handled = new Set<string>();
const SEEN_KEY = 'ask-nav-batches';

function seen(batchId: string): boolean {
  if (handled.has(batchId)) return true;
  try {
    return (JSON.parse(window.sessionStorage.getItem(SEEN_KEY) ?? '[]') as string[]).includes(batchId);
  } catch {
    return false;
  }
}

function markSeen(batchId: string) {
  handled.add(batchId);
  try {
    const list = (JSON.parse(window.sessionStorage.getItem(SEEN_KEY) ?? '[]') as string[]).slice(-50);
    window.sessionStorage.setItem(SEEN_KEY, JSON.stringify([...list, batchId]));
  } catch {
    // Private mode: the in-memory set still guards this tab.
  }
}

/** Waits until the browser shows `href`'s path, or a few seconds pass. */
async function waitForPath(href: string, maxMs = 8_000): Promise<void> {
  const path = href.split('?')[0];
  const started = Date.now();
  while (Date.now() - started < maxMs) {
    if (window.location.pathname === path) return;
    await sleep(100);
  }
}

export function NavigatorPlayer() {
  const ask = useAskOptional();
  const router = useRouter();
  const run = ask?.run ?? null;
  const batch: ScreenBatchView | null = run?.screen ?? null;
  const runId = run?.id ?? null;
  const busy = useRef(false);

  useEffect(() => {
    if (!runId || !batch || busy.current || seen(batch.batchId)) return;
    markSeen(batch.batchId);
    busy.current = true;
    const reduced = prefersReducedMotion();
    navigatorStore.set({
      runId,
      batchId: batch.batchId,
      steps: batch.steps.map(({ toolUseId, step }) => ({ id: toolUseId, text: stepText(step), status: 'waiting' })),
      cursor: { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2), visible: false },
      highlight: null,
      question: null,
      stopped: false,
      error: null,
    });
    void (async () => {
      try {
        const report = await runBatch(batch, {
          open: async (href) => {
            router.push(href);
            await waitForPath(href);
          },
          ask: askPerson,
          stopped: () => navigatorStore.get()?.stopped ?? false,
          onStep: (id, status) => navigatorStore.setStep(id, status),
          pointAt: async (el) => {
            if (!el) {
              navigatorStore.update((s) => ({ cursor: { ...s.cursor, visible: false }, highlight: null }));
              return;
            }
            const r = el.getBoundingClientRect();
            const { x, y } = centreOf(el);
            navigatorStore.update({ cursor: { x, y, visible: !reduced }, highlight: { top: r.top - 4, left: r.left - 4, width: r.width + 8, height: r.height + 8 } });
            await sleep(reduced ? 80 : 550);
          },
        });
        if (navigatorStore.get()?.stopped) return;
        await postScreenReport(runId, { action: 'report', report });
        navigatorStore.set(null);
      } catch (error) {
        navigatorStore.update({ error: error instanceof Error ? error.message : 'Something went wrong on your screen.' });
      } finally {
        busy.current = false;
      }
    })();
  }, [runId, batch, router]);

  // The run ended (done, cancelled, failed) while the rail was up: take it down.
  useEffect(() => {
    const state = navigatorStore.get();
    if (state && run && run.id === state.runId && run.status !== 'running' && run.status !== 'queued' && !busy.current) navigatorStore.set(null);
  }, [run]);

  return <NavigatorOverlay />;
}

const STATUS_ICON: Record<NavRailStep['status'], ReactNode> = {
  waiting: <span className="size-3.5 rounded-full border border-line" />,
  working: <Loader2 className="size-3.5 animate-spin text-brand" aria-hidden />,
  done: <Check className="size-3.5 text-positive" aria-hidden />,
  failed: <X className="size-3.5 text-danger" aria-hidden />,
  declined: <MinusCircle className="size-3.5 text-ink-muted" aria-hidden />,
  refused: <ShieldAlert className="size-3.5 text-warning" aria-hidden />,
  skipped: <MinusCircle className="size-3.5 text-ink-muted" aria-hidden />,
};

/** The rail, the cursor and the box around the control: drawn over the page, never read by the agent. */
export function NavigatorOverlay() {
  const nav = useNavigatorState();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !nav) return null;

  const stop = () => {
    navigatorStore.update({ stopped: true });
    nav.question?.answer(false);
    void postScreenReport(nav.runId, { action: 'stop' })
      .catch(() => null)
      .finally(() => navigatorStore.set(null));
  };

  return createPortal(
    <div data-navigator-ignore aria-live="polite">
      {nav.highlight ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[89] rounded-md ring-2 ring-brand/70 transition-all duration-300"
          style={{ top: nav.highlight.top, left: nav.highlight.left, width: nav.highlight.width, height: nav.highlight.height }}
        />
      ) : null}
      {nav.cursor.visible ? (
        <m.div
          aria-hidden
          data-testid="ask-navigator-cursor"
          className="pointer-events-none fixed left-0 top-0 z-[90]"
          initial={false}
          animate={{ x: nav.cursor.x, y: nav.cursor.y, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 220, damping: 26, mass: 0.7 }}
        >
          <div className="flex items-start gap-0.5">
            <svg width="14" height="16" viewBox="0 0 14 16" className="drop-shadow-sm" aria-hidden>
              <path d="M1 1 L1 13 L4.5 9.8 L7 15 L9.2 14 L6.8 8.9 L12 8.6 Z" className="fill-brand stroke-surface-raised" strokeWidth="1.2" strokeLinejoin="round" />
            </svg>
            <span className="mt-3 rounded-md bg-brand px-1.5 py-0.5 text-[11px] font-semibold leading-none text-on-brand shadow-shine">Ask</span>
          </div>
        </m.div>
      ) : null}
      <div
        role="status"
        data-testid="ask-navigator-rail"
        className="fixed bottom-4 left-1/2 z-[91] w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-line bg-surface-raised p-3 text-sm shadow-lg"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="font-semibold text-ink">Ask VCFO is working on your screen</span>
          <button type="button" onClick={stop} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs font-medium text-ink hover:bg-surface-sunken">
            <Square className="size-3" aria-hidden /> Stop
          </button>
        </div>
        <ol className="space-y-1">
          {nav.steps.map((step) => (
            <li key={step.id} className="flex items-center gap-2 text-ink-muted">
              {STATUS_ICON[step.status]}
              <span className={step.status === 'working' ? 'text-ink' : undefined}>{step.text}</span>
            </li>
          ))}
        </ol>
        {nav.question ? (
          <div className="mt-3 rounded-lg border border-warning/40 bg-warning/10 p-2">
            <p className="text-ink">Ask VCFO wants to click &ldquo;{nav.question.label}&rdquo;. This changes something. Allow it?</p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => nav.question?.answer(true)} className="rounded-md bg-brand px-2.5 py-1 text-xs font-semibold text-on-brand">
                Allow
              </button>
              <button type="button" onClick={() => nav.question?.answer(false)} className="rounded-md border border-line px-2.5 py-1 text-xs font-medium text-ink">
                Don&rsquo;t allow
              </button>
            </div>
          </div>
        ) : null}
        {nav.error ? <p className="mt-2 text-xs text-danger">{nav.error}</p> : null}
      </div>
    </div>,
    document.body,
  );
}
