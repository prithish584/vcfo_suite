'use client';

import { useQuery } from '@tanstack/react-query';
import type { ApprovalItem } from '@/lib/approvals';

/**
 * The one approval inbox (`GET /api/approvals`). It looks again every 20 seconds while something
 * lapses soon (an OTP request lives about ten minutes), and every minute otherwise.
 */
export function useApprovalsInbox(enabled = true) {
  return useQuery({
    queryKey: ['approvals-inbox'],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/approvals');
      const data = (await res.json().catch(() => ({}))) as { items?: ApprovalItem[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'request_failed');
      return data.items ?? [];
    },
    refetchInterval: (query) => (query.state.data?.some((i) => i.kind === 'otp') ? 20_000 : 60_000),
  });
}
