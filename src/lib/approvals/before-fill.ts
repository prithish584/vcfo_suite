import { findSubAgent } from '@/lib/assist-agents/catalog';
import { toApprovalItem } from './merge';
import type { ApprovalItem } from './types';

/**
 * "Before I fill" lists the person saved to come back to. They live only in this browser
 * (`beforeFillStorageKey` in `src/lib/card-agents/before-fill.ts`, written by "Save and come back"),
 * so the server cannot list them and the page adds them to the inbox itself.
 *
 * A saved list counts while it is fresh (14 days) and no run of that task on that engagement has
 * started since it was saved: once the agent has filled, the list is done. The storage key is never
 * removed today, so these two rules are what keeps a finished list out of the inbox.
 */

const PREFIX = 'vcfo.card-agent.before-fill.';
const FRESH_DAYS = 14;
const DAY_MS = 86_400_000;

export interface BeforeFillEngagement {
  id: string;
  companyName: string;
  slug?: string | null;
}

export interface BeforeFillRun {
  engagementId: string;
  taskId: string;
  startedAt: string;
}

/** The saved lists in storage: engagement id, task id and when they were saved. */
export function readSavedBeforeFill(storage: Pick<Storage, 'length' | 'key' | 'getItem'> | null | undefined): Array<{ engagementId: string; taskId: string; at: string }> {
  const out: Array<{ engagementId: string; taskId: string; at: string }> = [];
  try {
    if (!storage) return out;
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const rest = key.slice(PREFIX.length);
      const dot = rest.lastIndexOf('.');
      if (dot <= 0 || dot === rest.length - 1) continue;
      const parsed = JSON.parse(storage.getItem(key) ?? 'null') as { v?: number; at?: unknown; choices?: unknown } | null;
      if (parsed?.v !== 1 || typeof parsed.at !== 'string' || !parsed.choices || typeof parsed.choices !== 'object') continue;
      if (Object.keys(parsed.choices).length === 0) continue;
      out.push({ engagementId: rest.slice(0, dot), taskId: rest.slice(dot + 1), at: parsed.at });
    }
  } catch {
    return out;
  }
  return out;
}

/**
 * Inbox items for the saved lists still open. `cardHref` gives the card page for an engagement and
 * task (the page knows the reader's shell); a list for an engagement out of reach is left out.
 */
export function beforeFillApprovals(
  saved: ReadonlyArray<{ engagementId: string; taskId: string; at: string }>,
  input: {
    engagements: readonly BeforeFillEngagement[];
    runs: readonly BeforeFillRun[];
    now: Date;
    cardHref: (engagement: BeforeFillEngagement, taskId: string) => string | null;
  },
): ApprovalItem[] {
  const byId = new Map(input.engagements.map((e) => [e.id, e]));
  const out: ApprovalItem[] = [];
  for (const entry of saved) {
    const engagement = byId.get(entry.engagementId);
    const savedAt = new Date(entry.at).getTime();
    if (!engagement || Number.isNaN(savedAt)) continue;
    if (input.now.getTime() - savedAt > FRESH_DAYS * DAY_MS) continue;
    const ranSince = input.runs.some((r) => r.engagementId === entry.engagementId && r.taskId === entry.taskId && new Date(r.startedAt).getTime() >= savedAt);
    if (ranSince) continue;
    const task = findSubAgent(entry.taskId);
    const item = toApprovalItem({
      kind: 'before_fill',
      sourceId: `${entry.engagementId}.${entry.taskId}`,
      title: `${task?.form ?? entry.taskId}: finish the Before I fill list`,
      client: engagement.companyName,
      since: entry.at,
      href: input.cardHref(engagement, entry.taskId),
      actor: { label: 'You', you: true },
    });
    if (item) out.push(item);
  }
  return out;
}
