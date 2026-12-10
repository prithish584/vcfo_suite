/**
 * G13 in the live browser. The user's "Fill now" on the "Before I fill" screen is the approval:
 * Suite sends each field key with the SHA-256 of the value shown at that moment (LB-05). The
 * broker computes the same table (`approval-table.ts`, the engine's own `valueFor`) from the
 * profile the engine gets, minus the fields the user will type on the portal, and keeps only the
 * fields whose two hashes match. A value that changed after "Fill now" is therefore not approved.
 *
 * When the engine stops at a page's confirm table, the page is filled without a further click
 * only when every planned field is in the approval with the same value and was found by the
 * recipe itself or by a deterministic label match (T0 or T1). A field found by the AI (T3) or by
 * teach mode (T4), a value that changed, or a field outside the approval waits for the person.
 */
import { getPath, hasOwnData, pathParts } from '../../../extensions/vcfo-assist/src/engine/values';
import type { FieldOutcome, Recipe } from '../../../extensions/vcfo-assist/src/shared/types';
import { approvalTable, sha256 } from '../../../src/lib/live-browser/approval-table';
import { recipeFieldTakesKey, type ApprovedField } from '../../../src/lib/live-browser/contract';

export { sha256 };

const HEX64 = /^[0-9a-f]{64}$/;

export type Approval = ReadonlyMap<string, string>;

/**
 * Profile paths of the fields the user will type on the portal, removed so the engine leaves and
 * marks them (G16). The keys come from the client, so only keys of this recipe's own fields are
 * used, and the walk refuses prototype names and inherited keys (LB-03). Any other key is ignored.
 */
export function withoutTypeOnPortal(profile: Record<string, unknown>, recipe: Recipe, keys: readonly string[] | undefined): Record<string, unknown> {
  if (!keys?.length) return profile;
  const copy = structuredClone(profile);
  const fields = recipe.pages.flatMap((p) => p.fields);
  for (const key of keys) {
    const field = fields.find((f) => recipeFieldTakesKey(f.key, key));
    if (!field) continue;
    const path = pathParts(field.key === key && field.path ? field.path : key);
    const leaf = path?.pop();
    if (!path || !leaf) continue;
    const parent = path.length ? getPath(copy, path.join('.')) : copy;
    if (hasOwnData(parent, leaf)) delete (parent as Record<string, unknown>)[leaf];
  }
  return copy;
}

/**
 * The approval table: the fields the person approved whose value is still the one they saw. An
 * entry that is not a well-formed `{ key, valueSha256 }` is ignored. No entries approve nothing.
 */
export function buildApproval(rawRecipe: unknown, profile: Record<string, unknown>, approved: readonly ApprovedField[] | undefined): Approval {
  const seen = new Map<string, string>();
  for (const a of Array.isArray(approved) ? approved : []) {
    if (a && typeof a.key === 'string' && typeof a.valueSha256 === 'string' && HEX64.test(a.valueSha256)) seen.set(a.key, a.valueSha256);
  }
  const out = new Map<string, string>();
  for (const [key, hash] of approvalTable(rawRecipe, profile)) {
    if (seen.get(key) === hash) out.set(key, hash);
  }
  return out;
}

/** Null when the planned fields are covered; otherwise the labels that need the person's confirmation. */
export function unapproved(planned: readonly FieldOutcome[], approval: Approval): string[] | null {
  const out: string[] = [];
  for (const f of planned) {
    if (f.status !== 'planned') continue;
    const ok = f.value != null && approval.get(f.key) === sha256(f.value) && (f.tier === 'T0' || f.tier === 'T1');
    if (!ok) out.push(f.label);
  }
  return out.length ? out : null;
}
