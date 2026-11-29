import { approvalsBlockSchema, type BlockOf } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import { APPROVAL_KIND_LABEL, APPROVAL_KINDS, safeAppHref, sortApprovals, type ApprovalItem } from '@/lib/approvals';
import { clip, compactObject, displayDay, type CompactBlock, type TemplateContext } from './define';

/**
 * The chat's `approvals` block drawn from the one approval inbox (`listApprovalsInbox`, Phase 4
 * item 4), so the chat and the control room list the same things. The model never writes an item:
 * it may send item ids to pick some, and every title, kind, client and link comes from the inbox.
 * The block is staff-only (`STAFF_BLOCK_TYPES`); a client answer never carries it.
 */

/** The read tool whose result holds the inbox: `{ count, top: ApprovalItem[] }`. */
export const APPROVALS_INBOX_TOOL = 'listApprovalsInbox';

const MAX_ITEMS = 12;

const isKind = (value: unknown): value is ApprovalItem['kind'] => typeof value === 'string' && (APPROVAL_KINDS as readonly string[]).includes(value);

/** The inbox items in a tool result, checked field by field; anything malformed is dropped. */
export function inboxItemsOf(result: unknown): ApprovalItem[] {
  const list = Array.isArray(result) ? result : result && typeof result === 'object' && Array.isArray((result as { top?: unknown }).top) ? (result as { top: unknown[] }).top : [];
  return list.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || !isKind(r.kind) || typeof r.title !== 'string' || typeof r.since !== 'string') return [];
    const actor = r.actor && typeof r.actor === 'object' ? (r.actor as Record<string, unknown>) : {};
    return [
      {
        id: r.id,
        kind: r.kind,
        title: r.title,
        client: typeof r.client === 'string' ? r.client : null,
        since: r.since,
        due: typeof r.due === 'string' ? r.due : null,
        href: safeAppHref(typeof r.href === 'string' ? r.href : null),
        actor: { label: typeof actor.label === 'string' ? actor.label : 'Staff', you: actor.you === true },
      },
    ];
  });
}

/** "Acme Pvt Ltd · lapses 30 Nov 2026 · for a certifier other than Asha". */
function subOf(item: ApprovalItem): string | undefined {
  const due = item.due ? displayDay(item.due) : undefined;
  const parts = [item.client ?? undefined, due ? `lapses ${due}` : undefined, item.actor.you ? undefined : `for ${item.actor.label.charAt(0).toLowerCase()}${item.actor.label.slice(1)}`];
  return clip(parts.filter(Boolean).join(' · '), 160);
}

/**
 * The block for these inbox items, in inbox order (yours first, soonest to lapse first). `ids`, when
 * given, keeps only those items; an id the inbox did not return is dropped. Null for a client shell
 * or when nothing is left.
 */
export function approvalsBlockFromInbox(items: readonly ApprovalItem[], shell: AskShell, ids?: readonly string[]): BlockOf<'approvals'> | null {
  if (shell === 'client') return null;
  const wanted = ids && ids.length > 0 ? new Set(ids) : null;
  const picked = sortApprovals(items.filter((item) => !wanted || wanted.has(item.id)));
  const rows = picked.slice(0, MAX_ITEMS).flatMap((item) => {
    const id = clip(item.id, 80);
    const title = clip(item.title, 140);
    if (!id || id !== item.id || !title) return [];
    return [compactObject({ id, kind: APPROVAL_KIND_LABEL[item.kind], title, sub: subOf(item), href: safeAppHref(item.href) ?? undefined })];
  });
  if (rows.length === 0) return null;
  const parsed = approvalsBlockSchema.safeParse({ type: 'approvals', items: rows });
  return parsed.success ? parsed.data : null;
}

/**
 * The template's hydrate step: the inbox this turn's `listApprovalsInbox` call returned, narrowed
 * to the ids the model sent. Null when the tool was not called this turn.
 */
export function hydrateInboxApprovals(slots: Pick<CompactBlock, 'i'>, ctx: Pick<TemplateContext, 'shell' | 'toolResults'>): BlockOf<'approvals'> | null {
  const call = [...ctx.toolResults].reverse().find((r) => r.name === APPROVALS_INBOX_TOOL);
  if (!call) return null;
  return approvalsBlockFromInbox(inboxItemsOf(call.result), ctx.shell, slots.i);
}
