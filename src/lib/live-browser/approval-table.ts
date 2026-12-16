import { createHash } from 'node:crypto';
import { valueFor } from '../../../services/live-browser/src/portal-engine/engine/values';
import { expandRecipe, hasTemplates } from '../../../services/live-browser/src/portal-engine/engine/expand';
import { normalizeRecipe } from '../../../services/live-browser/src/portal-engine/recipes/normalize';
import type { Recipe } from '../../../services/live-browser/src/portal-engine/shared/types';
import type { ApprovedField } from './contract';

/**
 * THE G13 APPROVAL TABLE (LB-05), shared by Suite and the broker so both compute it the same way.
 *
 * For each recipe field the engine would fill, the table holds the SHA-256 of the value the engine
 * would type, using the engine's own `valueFor` over the same recipe and profile. Suite computes it
 * when the person sees "Before I fill" (and when the chat card is made); the person's "Fill now"
 * sends it with the start. The broker computes it again from the profile it fills with and keeps
 * only the fields whose two hashes match, so a value that changed in between waits for the person.
 *
 * It is pure: no database and no `server-only`, only `node:crypto` and the engine's value code.
 */

export const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

/** Field key → SHA-256 of its value, for every field with a value that is not asked of the user. */
export function approvalTable(rawRecipe: unknown, profile: Record<string, unknown>): Map<string, string> {
  let recipe = normalizeRecipe(rawRecipe as Recipe);
  if (hasTemplates(recipe)) recipe = expandRecipe(recipe, profile);
  const out = new Map<string, string>();
  for (const page of recipe.pages) {
    for (const field of page.fields) {
      if (field.askUser) continue;
      const value = valueFor(profile, field);
      if (value != null) out.set(field.key, sha256(value));
    }
  }
  return out;
}

/** The approval as the start body carries it. */
export function approvedFieldsFor(rawRecipe: unknown, profile: Record<string, unknown>): ApprovedField[] {
  return [...approvalTable(rawRecipe, profile)].map(([key, valueSha256]) => ({ key, valueSha256 }));
}
