import 'server-only';

import { z } from 'zod';
import type { AuthContext } from '@/auth/guards';
import type { DocRequest, TaskInstance } from '@/data/engagements';
import { listDocumentRequests, updateDocumentRequest } from '@/db/repositories/document-requests';
import { updateEngagement } from '@/db/repositories/engagements';
import { listTasks, updateTask } from '@/db/repositories/tasks';
import type { JsonValue } from '@/lib/ask/changeset/types';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { jsonTarget, loadEngagement, oneRow, recheckOf, STAFF_ROLES, unavailable } from '../shared';
import { STATUS_WORD } from '../statuses';
import { defineAction, type ActionContext, type ActionRecheck } from '../types';

/**
 * RECORDS.UPDATE (docs/specs/ask-general/SPEC.md, Changes 6; loop item 3.4).
 *
 * One T2 action that changes a field the screens already let staff change, through the same update
 * repository the screen calls: a task's status, due date or notes (`updateTask`), a document
 * request's status or label (`updateDocumentRequest`), and a project's stage or health
 * (`updateEngagement`). Only the fields in `RECORD_FIELDS` exist; any other is refused at parsing,
 * so the model cannot reach a column by naming it. It runs as the person, in their own scope (not
 * the chat's wider read scope), and only after they accept the card.
 */

type Entity = 'task' | 'request' | 'project';

interface FieldRule {
  label: string;
  /** Reads what the person or model typed into the stored value, or null when it is not one. */
  parse(raw: string): string | null;
  show(stored: string): string;
}

const enumField = (label: string, values: readonly string[], aliases: Record<string, string>, words: Record<string, string> = {}): FieldRule => ({
  label,
  parse: (raw) => {
    const key = raw.trim().toLowerCase().replace(/[\s_]+/g, '-');
    const hit = values.find((v) => v.toLowerCase() === key) ?? aliases[key];
    return hit ?? null;
  },
  show: (stored) => words[stored] ?? stored,
});

const dayField = (label: string): FieldRule => ({
  label,
  parse: (raw) => {
    const s = raw.trim();
    if (!s || s.toLowerCase() === 'none') return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const d = new Date(`${s}T00:00:00Z`);
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
  },
  show: (stored) => stored || 'No date',
});

const textField = (label: string, max: number): FieldRule => ({
  label,
  parse: (raw) => (raw.trim().length <= max ? raw.trim() : null),
  show: (stored) => stored || '(empty)',
});

const TASK_STATUSES = ['not-started', 'in-progress', 'awaiting-client', 'completed', 'not-applicable'] as const;
const REQUEST_STATUSES = ['pending', 'uploaded', 'approved', 'rejected'] as const;
const REQUEST_WORD: Record<string, string> = { pending: 'Pending', uploaded: 'Uploaded, to review', approved: 'Received and approved', rejected: 'Rejected' };

/** The allow-list: entity, then field. Nothing outside it can be changed from chat. */
export const RECORD_FIELDS = {
  task: {
    status: enumField('Status', TASK_STATUSES, { done: 'completed', complete: 'completed', open: 'in-progress', started: 'in-progress', waiting: 'awaiting-client', 'waiting-on-client': 'awaiting-client', 'n/a': 'not-applicable', na: 'not-applicable', cancelled: 'not-applicable' }, STATUS_WORD),
    dueAt: dayField('Due date'),
    notes: textField('Notes', 1000),
  },
  request: {
    status: enumField('Status', REQUEST_STATUSES, { received: 'approved', accepted: 'approved', done: 'approved', open: 'pending', reopened: 'pending', declined: 'rejected' }, REQUEST_WORD),
    label: textField('Label', 200),
  },
  project: {
    stage: enumField('Stage', ['Pre-Incorporation', 'Post-Incorporation', 'Operational Readiness'], { 'pre-incorporation': 'Pre-Incorporation', 'post-incorporation': 'Post-Incorporation', 'operational-readiness': 'Operational Readiness', operational: 'Operational Readiness' }),
    health: enumField('Health', ['on-track', 'at-risk', 'overdue'], { late: 'overdue' }),
  },
} as const satisfies Record<Entity, Record<string, FieldRule>>;

const ENTITY_LABEL: Record<Entity, string> = { task: 'Task', request: 'Document request', project: 'Project' };

const fieldEnum = z.enum(['status', 'dueAt', 'notes', 'label', 'stage', 'health']);

export const updateInput = z
  .object({
    engagementId: z.string().min(1),
    entity: z.enum(['task', 'request', 'project']),
    field: fieldEnum,
    /** For a task or a request: its id, or words from its title or label. Not used for a project. */
    record: z.string().trim().max(200).optional(),
    value: z.string().max(1000),
  })
  .superRefine((input, ctx) => {
    if (!Object.hasOwn(RECORD_FIELDS[input.entity], input.field)) {
      ctx.addIssue({ code: 'custom', path: ['field'], message: `${input.field} cannot be changed on a ${input.entity}. Allowed: ${Object.keys(RECORD_FIELDS[input.entity]).join(', ')}` });
    }
    if (input.entity !== 'project' && !input.record?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['record'], message: `Name the ${input.entity} (its id or words from its title)` });
    }
  });
export type UpdateInput = z.infer<typeof updateInput>;

const ruleOf = (input: UpdateInput): FieldRule => (RECORD_FIELDS[input.entity] as Record<string, FieldRule>)[input.field]!;

type Found<T> = { item: T } | { error: string };

/** One record of the client by id, or by words from its title; two or more matches are refused. */
function pick<T extends { id: string; engagementId: string }>(rows: T[], dbId: string, record: string, title: (r: T) => string, noun: string): Found<T> {
  const mine = rows.filter((r) => engagementDbId(r.engagementId) === dbId);
  const byId = mine.find((r) => r.id === record);
  if (byId) return { item: byId };
  const words = record.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = mine.filter((r) => words.every((w) => title(r).toLowerCase().includes(w)));
  if (hits.length === 1) return { item: hits[0]! };
  if (hits.length === 0) return { error: `No ${noun} of this client matches "${record}".` };
  return { error: `More than one ${noun} matches "${record}": ${hits.slice(0, 5).map(title).join('; ')}. Say which one.` };
}

type Loaded = { company: string; dbId: string; recordLabel: string; current: string; recordId: string | null } | { error: string };

async function loadRecord(auth: AuthContext, input: UpdateInput): Promise<Loaded> {
  const loaded = await loadEngagement(auth, input.engagementId);
  if (!loaded) return { error: 'This project is not available.' };
  const dbId = loaded.row.id;
  const company = loaded.companyName;
  if (input.entity === 'project') {
    const current = String((loaded.row as Record<string, unknown>)[input.field] ?? '');
    return { company, dbId, recordLabel: company, current, recordId: null };
  }
  if (input.entity === 'task') {
    const found = pick<TaskInstance>(await listTasks(auth), dbId, input.record ?? '', (t) => t.title ?? t.checklistKey ?? 'Task', 'task');
    if ('error' in found) return found;
    const t = found.item;
    const current = input.field === 'status' ? t.status : input.field === 'dueAt' ? (t.dueAt?.slice(0, 10) ?? '') : (t.notes ?? '');
    return { company, dbId, recordLabel: t.title ?? t.checklistKey ?? 'Task', current, recordId: t.id };
  }
  const found = pick<DocRequest>(await listDocumentRequests(auth), dbId, input.record ?? '', (r) => r.label, 'document request');
  if ('error' in found) return found;
  const r = found.item;
  return { company, dbId, recordLabel: r.label, current: input.field === 'status' ? r.status : r.label, recordId: r.id };
}

async function check(actx: ActionContext, input: UpdateInput): Promise<ActionRecheck & { found?: Exclude<Loaded, { error: string }> }> {
  const found = await loadRecord(actx.auth, input);
  if ('error' in found) return unavailable(found.error);
  const rule = ruleOf(input);
  const next = rule.parse(input.value);
  const fields = { oldValue: found.current, value: next ?? input.value, displayOld: rule.show(found.current), displayNew: next === null ? input.value : rule.show(next) };
  return {
    ...recheckOf(
      [
        { rule: 'scope', ok: true },
        next === null ? { rule: 'format', ok: false, message: `"${input.value}" is not a ${rule.label.toLowerCase()} this field takes.` } : { rule: 'format', ok: true },
        next !== null && next === found.current ? { rule: 'conflict', ok: false, message: `It is already ${rule.show(next)}.` } : { rule: 'conflict', ok: true },
      ],
      fields,
    ),
    found,
  };
}

/** Writes one stored value through the entity's own update repository. */
async function write(auth: AuthContext, entity: Entity, field: string, ids: { dbId: string; recordId: string | null }, stored: string): Promise<boolean> {
  if (entity === 'task') {
    // updateTask clears the due date on null; the app type has no null, so the cast says so.
    const patch: Partial<TaskInstance> =
      field === 'status' ? { status: stored as TaskInstance['status'] } : field === 'dueAt' ? { dueAt: (stored || null) as string } : { notes: stored };
    return Boolean(await updateTask(auth, ids.recordId!, patch));
  }
  if (entity === 'request') {
    const patch = field === 'status' ? { status: stored as DocRequest['status'] } : { label: stored };
    return Boolean(await updateDocumentRequest(auth, ids.recordId!, patch));
  }
  return Boolean(await updateEngagement(auth, ids.dbId, { [field]: stored }));
}

export const updateRecord = defineAction({
  name: 'records.update',
  description:
    "Change one field of one record of a client, after the person approves a card. Allowed: a task's status, dueAt (YYYY-MM-DD) or notes; a document request's status (pending, uploaded, approved = received, rejected) or label; a project's stage or health. Name the task or request in record (its id, or words from its title or label). For example \"set WebPT's PAN status to received\" is entity request, record PAN, field status, value received.",
  capability: 'Change a task, document request or project field, for example mark a document received',
  input: updateInput,
  tier: 'T2',
  roles: STAFF_ROLES,
  common: true,
  async preview(actx, input) {
    const checked = await check(actx, input);
    const found = checked.found;
    const { found: _drop, ...rest } = checked;
    return oneRow({
      title: `${ENTITY_LABEL[input.entity]} for ${found?.company ?? 'this client'}`,
      tier: 'T2',
      engagementId: input.engagementId,
      action: 'records.update',
      target: jsonTarget({ engagementId: input.engagementId, entity: input.entity, field: input.field, record: found?.recordId ?? input.record }),
      label: `${found?.recordLabel ?? ENTITY_LABEL[input.entity]}: ${ruleOf(input).label}`,
      checked: rest,
    });
  },
  async recheck(actx, input) {
    const { found: _drop, ...rest } = await check(actx, input);
    return rest;
  },
  async execute(actx, input) {
    const checked = await check(actx, input);
    if (!checked.canApply || !checked.found) return { ok: false, error: checked.heldReason ?? 'This change cannot be made.' };
    const { found } = checked;
    const stored = checked.value;
    const done = await write(actx.auth, input.entity, input.field, found, stored);
    if (!done) return { ok: false, error: 'This record is no longer available.' };
    const rule = ruleOf(input);
    return {
      ok: true,
      summary: `Set ${found.recordLabel}'s ${rule.label.toLowerCase()} to ${rule.show(stored)}`,
      undo: { engagementId: input.engagementId, entity: input.entity, field: input.field, record: found.recordId, previous: found.current, applied: stored },
    };
  },
  async undo(actx, raw: JsonValue) {
    const u = raw as { engagementId: string; entity: Entity; field: UpdateInput['field']; record: string | null; previous: string; applied: string };
    const input = { engagementId: u.engagementId, entity: u.entity, field: u.field, record: u.record ?? undefined, value: u.previous };
    const found = await loadRecord(actx.auth, input);
    if ('error' in found) return { ok: false, error: found.error };
    if (found.current !== u.applied) return { ok: false, error: 'It was changed again after this, so it was left as it is.' };
    const done = await write(actx.auth, u.entity, u.field, found, u.previous);
    return done ? { ok: true, summary: `Put ${found.recordLabel} back to ${ruleOf(input).show(u.previous)}` } : { ok: false, error: 'This record is no longer available.' };
  },
});
