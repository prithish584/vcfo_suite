// The plain helpers behind SubmitBlockNote, kept out of the component file so fast refresh
// keeps working there.

/**
 * One reason that keeps a Submit (or Save, Send, Create) button disabled.
 *
 * - `when` is the same condition that disables the button. Build the button's `disabled` from the
 *   blockers, so the reason and the button can never disagree.
 * - `reason` is one short line in plain words, for example "Pick a client".
 * - `to` is where the missing thing is filled. An element id on this page ("assign-client") scrolls
 *   to that field and focuses it. An app path ("/app/admin/settings/agents", or one made with
 *   `fillHref` so the field is focused on arrival) opens that page. A function runs your own move,
 *   for example "open the Team tab, then focus the field". Leave it out when there is no one place.
 */
export type SubmitBlocker = {
  when: unknown;
  reason: string;
  to?: string | (() => void);
  /**
   * Open the path with a full page load instead of an in-app move. Paths under /api/ (a sign-in
   * redirect) always load in full; set this for a page that reads its address only when it opens.
   */
  reload?: boolean;
};

/** The first blocker whose condition holds, or null when nothing stops the submit. */
export function firstBlocker(list: readonly SubmitBlocker[]): SubmitBlocker | null {
  return list.find((b) => Boolean(b.when)) ?? null;
}

/** The hash that asks the next page to focus one field: `#fill=<element id>`. */
export const FILL_HASH_PREFIX = '#fill=';

/** A link to a field on another page: the path plus `#fill=<id>`. */
export function fillHref(path: string, fieldId: string): string {
  return `${path}${FILL_HASH_PREFIX}${encodeURIComponent(fieldId)}`;
}

const FOCUSABLE = 'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** How long the field we moved to stays highlighted. */
const FLASH_MS = 2000;

/**
 * Scrolls to the element with this id, focuses it (or the first field inside it) and flashes it.
 * Returns false when the element is not on the page.
 */
export function focusFill(id: string): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById(id);
  if (!el) return false;
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth', block: 'center' });
  const field = el.matches(FOCUSABLE) ? el : el.querySelector<HTMLElement>(FOCUSABLE);
  field?.focus({ preventScroll: true });
  el.classList.add('notified-flash');
  window.setTimeout(() => el.classList.remove('notified-flash'), FLASH_MS);
  return true;
}
