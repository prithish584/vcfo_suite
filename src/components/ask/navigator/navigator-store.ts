'use client';

import { useSyncExternalStore } from 'react';
import type { ScreenStepStatus } from '@/lib/navigator/types';

/**
 * What the navigator player shows (docs/context/notes/ask-navigator.md): the step rail, the cursor,
 * the box around the control it is about to press, and an Allow / Don't allow question when a click
 * changes something. A tiny store, so the rail and the cursor render apart from the player's logic.
 */

export interface NavRailStep {
  id: string;
  text: string;
  status: 'waiting' | 'working' | ScreenStepStatus;
}

export interface NavQuestion {
  /** The control's name, as the screen shows it. */
  label: string;
  answer: (allowed: boolean) => void;
}

export interface NavigatorState {
  runId: string;
  batchId: string;
  steps: NavRailStep[];
  cursor: { x: number; y: number; visible: boolean };
  highlight: { top: number; left: number; width: number; height: number } | null;
  question: NavQuestion | null;
  /** True once the person pressed Stop; the player stops before its next step. */
  stopped: boolean;
  error: string | null;
}

let state: NavigatorState | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export const navigatorStore = {
  get: () => state,
  set(next: NavigatorState | null) {
    state = next;
    emit();
  },
  update(patch: Partial<NavigatorState> | ((s: NavigatorState) => Partial<NavigatorState>)) {
    if (!state) return;
    state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
    emit();
  },
  setStep(id: string, status: NavRailStep['status']) {
    navigatorStore.update((s) => ({ steps: s.steps.map((step) => (step.id === id ? { ...step, status } : step)) }));
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useNavigatorState(): NavigatorState | null {
  return useSyncExternalStore(navigatorStore.subscribe, navigatorStore.get, () => null);
}

/** Asks the person in the rail and waits for their answer. Stop counts as Don't allow. */
export function askPerson(label: string): Promise<boolean> {
  return new Promise((resolve) => {
    navigatorStore.update({
      question: {
        label,
        answer: (allowed) => {
          navigatorStore.update({ question: null });
          resolve(allowed);
        },
      },
    });
  });
}
