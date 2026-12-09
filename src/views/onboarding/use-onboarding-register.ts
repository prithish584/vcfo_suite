'use client';

import { useCallback, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/projects/engagements-db';
import { errorMessage } from '@/lib/toast-errors';
import type { OnboardingRegister } from '@/lib/onboarding/bulk/register';
import type { BulkCreateOutcome, BulkPreview } from '@/lib/onboarding/bulk/types';

export const ONBOARDING_REGISTER_KEY = ['onboarding-register'] as const;

/** Rows per create call. Each row builds its calendar inside the call, so a chunk stays small. */
const CHUNK = 3;

export type BulkRun = {
  running: boolean;
  /** Rows sent so far, of `total`. */
  done: number;
  total: number;
  results: BulkCreateOutcome[];
  /** Set when a whole call failed; the run stops there and can be started again. */
  error: string | null;
  stopped: boolean;
};

const IDLE_RUN: BulkRun = { running: false, done: 0, total: 0, results: [], error: null, stopped: false };

/** The onboarding register (client onboarding M5): every client folder next to its project. */
export function useOnboardingRegister() {
  const register = useQuery({
    queryKey: ONBOARDING_REGISTER_KEY,
    queryFn: () => apiFetch<OnboardingRegister>('/api/onboarding/register', { fallbackError: 'Could not load the onboarding register.' }),
    staleTime: 30_000,
  });
  return { register: register.data ?? null, registerLoading: register.isPending, registerError: register.error };
}

/**
 * Bulk create from a CSV (client onboarding M5): a preview of the chosen file, then the ready rows
 * sent a few at a time, one call after another, so the page shows the progress and a person may
 * stop between calls. Sending the same file again skips the rows already created, so a stopped or
 * broken run is simply checked again and restarted.
 */
export function useBulkCreate() {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [run, setRun] = useState<BulkRun>(IDLE_RUN);
  const stopRef = useRef(false);

  const preview = useMutation({
    mutationFn: (csv: string) =>
      apiFetch<{ preview: BulkPreview }>('/api/onboarding/bulk/preview', {
        method: 'POST',
        body: JSON.stringify({ csv }),
        fallbackError: 'Could not check the file.',
      }),
  });

  /** Reads the chosen file and checks it. Nothing is created yet. */
  const pickFile = useCallback(
    async (picked: File) => {
      const csv = await picked.text();
      setFile({ name: picked.name, csv });
      setRun(IDLE_RUN);
      preview.mutate(csv);
    },
    [preview],
  );

  const clearFile = useCallback(() => {
    setFile(null);
    setRun(IDLE_RUN);
    preview.reset();
  }, [preview]);

  /** Creates the ready rows of the checked file, a few per call, until done or stopped. */
  const createReady = useCallback(async () => {
    const rows = preview.data?.preview.rows.filter((r) => r.status === 'ready').map((r) => r.rowNumber) ?? [];
    if (!file || rows.length === 0) return;
    stopRef.current = false;
    let state: BulkRun = { ...IDLE_RUN, running: true, total: rows.length };
    setRun(state);
    for (let i = 0; i < rows.length; i += CHUNK) {
      if (stopRef.current) {
        state = { ...state, stopped: true };
        break;
      }
      const chunk = rows.slice(i, i + CHUNK);
      try {
        const res = await apiFetch<{ results: BulkCreateOutcome[] }>('/api/onboarding/bulk', {
          method: 'POST',
          body: JSON.stringify({ csv: file.csv, rows: chunk }),
          fallbackError: 'Could not create the projects.',
        });
        state = { ...state, done: state.done + chunk.length, results: [...state.results, ...res.results] };
        setRun(state);
      } catch (err) {
        state = { ...state, error: errorMessage(err) };
        break;
      }
    }
    setRun({ ...state, running: false });
    void queryClient.invalidateQueries({ queryKey: ONBOARDING_REGISTER_KEY });
    void queryClient.invalidateQueries({ queryKey: ['engagements'] });
  }, [file, preview.data, queryClient]);

  const stop = useCallback(() => {
    stopRef.current = true;
  }, []);

  /** Checks the same file again, for example after a stopped run or a fix in the app. */
  const recheck = useCallback(() => {
    if (!file) return;
    setRun(IDLE_RUN);
    preview.mutate(file.csv);
  }, [file, preview]);

  return {
    file,
    pickFile,
    clearFile,
    recheck,
    preview: preview.data?.preview ?? null,
    previewing: preview.isPending,
    previewError: preview.error,
    run,
    createReady,
    stop,
  };
}
