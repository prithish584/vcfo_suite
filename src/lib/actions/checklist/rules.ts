import { getItem, type ChecklistField } from '@/data/checklist';
import { coerceOwnershipType } from '@/data/engagements';
import { entryForField, FIELD_CATALOG } from '@/lib/ask/field-catalog';
import { checkFormat } from '@/lib/ask/data-router/formats';
import { maskIdentityValue } from '@/lib/ask/mask';
import type { JsonValue, RowCheck } from '@/lib/ask/changeset/types';
import { expandRepeatEntry, isRepeatField, repeatFieldId, showWhenMatches } from '@/lib/checklist/checklist-repeat';
import { getClientResponseFields, type ChecklistItemResponses } from '@/lib/checklist/checklist-responses';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { checklistGateViewerFrom, gateActiveCatalog, getStepGate } from '@/lib/checklist/checklist-step-gate';
import { validateStepAgainstState } from '@/lib/checklist/checklist-step-validation';
import { canRoleEditField, isClientOnlyField, MANAGER_APPROVAL_STEP_ID } from '@/lib/incorporation/pre-inc-direct-flow';
import { isAdminOrManager } from '@/lib/auth';

/**
 * The checks one checklist row goes through, when it is proposed, when it is edited and again at
 * the click: the same step gate, field ownership, conditions and step validators as the screen.
 * Reads only. A row that fails `gate`, `owner` or `condition` is held; a row that fails `format`,
 * `answer` or `validator` waits for an edit; `conflict`, `other_step` and `documents_differ` only ask for a
 * closer look, so the person may still accept the row.
 */
export interface ResponseTarget {
  engagementId: string;
  stepId: string;
  fieldId: string;
  group?: string;
  entryId?: string;
  /** The entry does not exist yet; saving the first row adds it. */
  newEntry?: boolean;
  /** A step only a manager may approve: the card goes to the manager. */
  needsManager?: boolean;
  /** `checklist.attachFile` only: the chat attachment to copy to the step. */
  attachmentId?: string;
  /** An admin or a manager pressed "Update anyway": the row may change a finished (submitted) step. */
  updateFinished?: boolean;
}

type StepState = Record<string, ChecklistItemStateSlice | undefined>;

export interface RowEngagement {
  ownershipType?: unknown;
  parentEntityName?: string | null;
  parentEntityAddress?: string | null;
  parentEntityRegistrationNumber?: string | null;
}

const NOT_BLOCKING: ReadonlySet<string> = new Set(['conflict', 'other_step', 'documents_differ']);
const HOLDS: ReadonlySet<string> = new Set(['gate', 'owner', 'condition']);

export function rowCanApply(checks: readonly RowCheck[]): boolean {
  return checks.every((check) => check.ok || NOT_BLOCKING.has(check.rule));
}

export function heldReasonOf(checks: readonly RowCheck[]): string | null {
  return checks.find((check) => !check.ok && HOLDS.has(check.rule))?.message ?? null;
}

export function responseKey(target: Pick<ResponseTarget, 'fieldId' | 'group' | 'entryId'>): string {
  return target.group && target.entryId ? repeatFieldId(target.group, target.entryId, target.fieldId) : target.fieldId;
}

/** The field as the screen sees it; on a list, with its condition pointing at this entry. */
export function fieldOf(target: Pick<ResponseTarget, 'stepId' | 'fieldId' | 'group' | 'entryId'>): ChecklistField | null {
  const item = getItem(target.stepId);
  if (!item) return null;
  const fields = getClientResponseFields(item);
  if (!target.group || !target.entryId) return fields.find((field) => field.id === target.fieldId) ?? null;
  const group = fields.find((field) => field.id === target.group);
  if (!group || !isRepeatField(group)) return null;
  return expandRepeatEntry(group, target.entryId).find((field) => field.id === responseKey(target)) ?? null;
}

export function needsManagerApproval(stepId: string): boolean {
  return stepId === MANAGER_APPROVAL_STEP_ID;
}

function ownerMessage(stepId: string, key: string, slice?: object | null): string {
  return isClientOnlyField(stepId, key, slice) ? 'The client fills this field.' : 'The project lead fills this field.';
}

/** A value already on the screen for the same fact, on another step. */
export function otherStepValue(
  target: ResponseTarget,
  entryIndex: number | null,
  state: StepState,
): { stepTitle: string; value: string } | null {
  const here = entryForField(target.stepId, target.fieldId, target.group);
  if (!here) return null;
  const catalog = FIELD_CATALOG.find((entry) => entry.key === here.key);
  for (const use of catalog?.uses ?? []) {
    if (use.source !== 'checklist' || use.ref === target.stepId || use.repeat) continue;
    const field = use.field.includes('#') ? (entryIndex ? use.field.replace('#', String(entryIndex)) : null) : use.field;
    const value = field ? state[use.ref]?.responses?.[field]?.trim() : '';
    if (value) return { stepTitle: getItem(use.ref)?.title ?? use.ref, value };
  }
  return null;
}

export interface RowCheckResult {
  checks: RowCheck[];
  heldReason: string | null;
  oldValue: string;
  /** The value in the shape the screen stores. */
  value: string;
  sensitive: boolean;
}

/** The step gate's kind for this person: `done` is a finished step, which is never reopened from a card. */
export function stepGateKind(state: StepState, role: string, stepId: string): string {
  return getStepGate(gateActiveCatalog(state, checklistGateViewerFrom('admin', role)), stepId).kind;
}

export function checkResponseRow(input: {
  role: string;
  target: ResponseTarget;
  value: string;
  state: StepState;
  /** Answers of earlier rows on the same card, which release a condition or join a whole-step rule. */
  pending?: ChecklistItemResponses;
  engagement: RowEngagement;
  isFile?: boolean;
}): RowCheckResult {
  const { role, target, state, engagement } = input;
  const key = responseKey(target);
  const entry = entryForField(target.stepId, target.fieldId, target.group);
  const sensitive = entry?.sensitivity === 'identity';
  const saved = state[target.stepId]?.responses ?? {};
  const responses: ChecklistItemResponses = { ...saved, ...input.pending };
  // A new entry counts as on the list, so the step's rules read it the way they will after saving.
  if (target.group && target.entryId && !(responses[target.group] ?? '').split(',').includes(target.entryId)) {
    responses[target.group] = [responses[target.group], target.entryId].filter(Boolean).join(',');
  }
  const oldValue = saved[key]?.trim() ?? '';
  const checks: RowCheck[] = [];

  let value = input.value.trim();
  if (!input.isFile) {
    if (!value) checks.push({ rule: 'answer', ok: false, message: 'This needs your answer.' });
    else if (entry) {
      const format = checkFormat(entry, value);
      value = format.value;
      checks.push({ rule: 'format', ok: format.ok, ...(format.message ? { message: format.message } : {}) });
    }
  }

  const gates = gateActiveCatalog(state, checklistGateViewerFrom('admin', role));
  const gate = getStepGate(gates, target.stepId);
  const title = getItem(target.stepId)?.title ?? target.stepId;
  if (gate.kind === 'locked') {
    // PLAN K: a step that is only not open yet takes the value as a draft. A save never submits, so
    // the order steps are submitted in (and every approval) is unchanged.
    checks.push({ rule: 'gate', ok: true, message: gate.blockedByTitle ? `Saved as a draft: "${title}" opens after "${gate.blockedByTitle}".` : `Saved as a draft: "${title}" is not open yet.` });
  } else if (gate.kind === 'done') {
    if (target.updateFinished && isAdminOrManager(role)) {
      checks.push({ rule: 'gate', ok: true, message: `"${title}" is finished; this changes it because you chose Update anyway.` });
    } else {
      // Say why it is held, and that an admin or a manager may still change it.
      const anyway = isAdminOrManager(role) ? ' You can also press Update anyway.' : ' An admin or a manager can update it anyway.';
      checks.push({ rule: 'gate', ok: false, finished: true, message: `Held: "${title}" is finished (submitted), so a fill does not change it. It has to be reopened first.${anyway}` });
    }
  } else if (gate.kind === 'waiting' && !target.needsManager) {
    checks.push({ rule: 'gate', ok: false, message: `Held: ${gate.message ?? `"${title}" is waiting on someone.`}` });
  } else {
    checks.push({ rule: 'gate', ok: true });
  }

  // DR-04: a step the manager assigned to the lead is the lead's to fill.
  const slice = state[target.stepId];
  const owner = canRoleEditField(role, target.stepId, key, slice);
  checks.push({ rule: 'owner', ok: owner, ...(owner ? {} : { message: `Held: ${ownerMessage(target.stepId, key, slice)}` }) });

  const field = fieldOf(target);
  if (!field) checks.push({ rule: 'condition', ok: false, message: 'Held: this field is not on the step.' });
  else if (field.showWhen && !showWhenMatches(field.showWhen, responses[field.showWhen.field])) {
    const parent = fieldOf({ ...target, fieldId: field.showWhen.field.split('.').pop() ?? field.showWhen.field });
    const label = parent?.label ?? 'another answer';
    const answer = responses[field.showWhen.field]?.trim();
    checks.push({
      rule: 'condition',
      ok: false,
      message: answer ? `Held: this field does not apply while "${label}" is ${answer}.` : `Held until "${label}" is answered.`,
    });
  }

  if (value && !input.isFile && checks.every((check) => check.ok || check.rule !== 'format')) {
    const errors = validateStepAgainstState({
      itemId: target.stepId,
      responses: { ...responses, [key]: value },
      state,
      engagement: { ...engagement, ownershipType: coerceOwnershipType(engagement.ownershipType) },
    }).errors;
    if (errors[key]) checks.push({ rule: 'validator', ok: false, message: errors[key] });
    else checks.push({ rule: 'validator', ok: true });
  }

  if (oldValue && value && oldValue !== value) {
    checks.push({ rule: 'conflict', ok: false, message: 'A different value is already saved. Accepting replaces it.' });
  }
  if (value && !input.isFile) {
    const position = target.group && target.entryId ? (saved[target.group] ?? '').split(',').indexOf(target.entryId) + 1 : null;
    const other = otherStepValue(target, position || null, state);
    if (other && other.value !== value) {
      checks.push({
        rule: 'other_step',
        ok: false,
        message: `"${other.stepTitle}" holds ${sensitive ? maskIdentityValue(other.value) : other.value}.`,
      });
    }
  }
  return { checks, heldReason: heldReasonOf(checks), oldValue, value, sensitive };
}

export function displayValue(value: JsonValue, sensitive: boolean, options?: ChecklistField['options']): string {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value);
  if (!text) return '';
  if (sensitive) return maskIdentityValue(text);
  return options?.find((option) => option.value === text)?.label ?? text;
}
