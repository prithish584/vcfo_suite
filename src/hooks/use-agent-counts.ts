'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AgentRunItem } from '@/lib/card-agents/overview';
import { countAgentRuns, type AgentCounts } from '@/lib/assist-agents/leads';

/**
 * The open agent runs counted per lead and per worker, for the sidebar's Agents group and the
 * Agents page (`GET /api/agent-runs?state=open&period=all`). It looks again every minute.
 */
export function useAgentCounts(enabled = true): { counts: AgentCounts | null; runs: AgentRunItem[]; isLoading: boolean } {
  const query = useQuery({
    queryKey: ['agent-runs', 'open-counts'],
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const res = await fetch('/api/agent-runs?state=open&period=all', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return ((await res.json()) as { runs?: AgentRunItem[] }).runs ?? [];
    },
  });
  const runs = useMemo(() => query.data ?? [], [query.data]);
  const counts = useMemo(() => (query.data ? countAgentRuns(query.data) : null), [query.data]);
  return { counts, runs, isLoading: query.isLoading };
}
