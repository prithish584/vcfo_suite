import { APPROVAL_KINDS, type ApprovalItem, type ApprovalKind } from './types';

/**
 * Pure helpers for the approval inbox: build one item safely, merge the lists the sources return,
 * and sort them. Items the reader may act on come first, then the one that lapses soonest, then the
 * one that has waited longest.
 */

const MAX_TITLE = 140;
const MAX_CLIENT = 160;
const MAX_HREF = 300;

/** An in-app path, or null. Anything else (an outside address, `//host`, a script URL) is dropped. */
export function safeAppHref(href: string | null | undefined): string | null {
  if (typeof href !== 'string') return null;
  const value = href.trim();
  return /^\/app\/[^/\\]/.test(value) && value.length <= MAX_HREF ? value : null;
}

const clipText = (value: string | null | undefined, max: number): string | null => {
  const text = (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
  return text || null;
};

const isoOf = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

export interface ApprovalInput {
  kind: ApprovalKind;
  /** The row id in its own table (or storage key); the item id becomes `<kind>:<sourceId>`. */
  sourceId: string;
  title: string;
  client?: string | null;
  since: Date | string;
  due?: Date | string | null;
  href?: string | null;
  actor: { label: string; you: boolean };
}

/** One inbox item, with the text clipped and the link checked. Null when it has no title or start. */
export function toApprovalItem(input: ApprovalInput): ApprovalItem | null {
  const title = clipText(input.title, MAX_TITLE);
  const since = isoOf(input.since);
  if (!title || !since || !input.sourceId || !(APPROVAL_KINDS as readonly string[]).includes(input.kind)) return null;
  return {
    id: `${input.kind}:${input.sourceId}`,
    kind: input.kind,
    title,
    client: clipText(input.client, MAX_CLIENT),
    since,
    due: isoOf(input.due),
    href: safeAppHref(input.href),
    actor: { label: clipText(input.actor.label, 80) ?? 'Staff', you: input.actor.you === true },
  };
}

/** Yours first, then the soonest to lapse (no expiry last), then the longest waiting, then by id. */
export function compareApprovals(a: ApprovalItem, b: ApprovalItem): number {
  if (a.actor.you !== b.actor.you) return a.actor.you ? -1 : 1;
  if (a.due !== b.due) {
    if (!a.due) return 1;
    if (!b.due) return -1;
    return a.due.localeCompare(b.due);
  }
  if (a.since !== b.since) return a.since.localeCompare(b.since);
  return a.id.localeCompare(b.id);
}

export function sortApprovals(items: readonly ApprovalItem[]): ApprovalItem[] {
  return [...items].sort(compareApprovals);
}

/** Every source's list as one, each item once (the first copy wins), sorted. */
export function mergeApprovals(...lists: ReadonlyArray<ReadonlyArray<ApprovalItem | null | undefined>>): ApprovalItem[] {
  const seen = new Map<string, ApprovalItem>();
  for (const list of lists) {
    for (const item of list) {
      if (item && !seen.has(item.id)) seen.set(item.id, item);
    }
  }
  return sortApprovals([...seen.values()]);
}

/** Counts by kind, for a heading such as "3 review cards, 1 OTP". */
export function countApprovals(items: readonly ApprovalItem[]): Record<ApprovalKind, number> {
  const out = Object.fromEntries(APPROVAL_KINDS.map((k) => [k, 0])) as Record<ApprovalKind, number>;
  for (const item of items) out[item.kind] += 1;
  return out;
}
