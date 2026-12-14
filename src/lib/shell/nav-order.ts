/**
 * A person's own sidebar order (owner request, 14 Dec 2026). Each person drags the sidebar rows
 * into the order they like; the order is saved on the server per person, so it is the same on
 * every laptop, and it never changes anybody else's sidebar.
 *
 * The saved order is a list of row keys. It only chooses the order of the rows a person can
 * already see: access control still decides which rows exist. These helpers are pure, so the
 * rules can be tested without the shell.
 */

/** The sidebars that keep an order: the staff shell and the client portal. */
export const NAV_ORDER_SURFACES = ['staff', 'portal'] as const;
export type NavOrderSurface = (typeof NAV_ORDER_SURFACES)[number];

/** The most keys one saved order may hold, and the longest key. A sidebar has about 30 rows. */
export const NAV_ORDER_MAX_KEYS = 80;
export const NAV_ORDER_MAX_KEY_LENGTH = 200;

export function isNavOrderSurface(value: unknown): value is NavOrderSurface {
  return typeof value === 'string' && (NAV_ORDER_SURFACES as readonly string[]).includes(value);
}

/** Keep only usable keys: strings, short, no repeats, and not too many. Anything else is null. */
export function cleanNavOrder(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const key of value) {
    if (typeof key !== 'string' || key.length === 0 || key.length > NAV_ORDER_MAX_KEY_LENGTH) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= NAV_ORDER_MAX_KEYS) break;
  }
  return out.length > 0 ? out : null;
}

/**
 * The rows in the person's order. `defaultKeys` is the sidebar as the app draws it today;
 * `saved` is the person's order (or null for the default). Keys the person saved that are not
 * on the sidebar any more are ignored. A row the person has never placed (a new page, or a page
 * they were just given access to) goes right after the row it follows by default, so it lands
 * in a sensible place instead of at the bottom.
 */
export function applyNavOrder(defaultKeys: readonly string[], saved: readonly string[] | null | undefined): string[] {
  if (!saved || saved.length === 0) return [...defaultKeys];
  const present = new Set(defaultKeys);
  const result: string[] = [];
  const placed = new Set<string>();
  for (const key of saved) {
    if (present.has(key) && !placed.has(key)) {
      result.push(key);
      placed.add(key);
    }
  }
  defaultKeys.forEach((key, i) => {
    if (placed.has(key)) return;
    // Walk back to the nearest default neighbour that is already placed.
    let at = -1;
    for (let j = i - 1; j >= 0; j -= 1) {
      const idx = result.indexOf(defaultKeys[j]!);
      if (idx >= 0) {
        at = idx;
        break;
      }
    }
    result.splice(at + 1, 0, key);
    placed.add(key);
  });
  return result;
}

/** Move `active` to where `over` is now (the drop of one drag). */
export function moveNavKey(keys: readonly string[], active: string, over: string): string[] {
  const from = keys.indexOf(active);
  const to = keys.indexOf(over);
  if (from < 0 || to < 0 || from === to) return [...keys];
  const out = [...keys];
  out.splice(from, 1);
  out.splice(to, 0, active);
  return out;
}

/**
 * The order to save after a drag. `visible` is the new order of the rows on screen. Rows the
 * person had placed before but cannot see right now (access taken away for a while) keep their
 * place after the row they followed, so they come back where the person put them.
 */
export function mergeNavOrder(previous: readonly string[] | null | undefined, visible: readonly string[]): string[] {
  const result = [...visible];
  if (!previous) return result;
  const inResult = new Set(result);
  previous.forEach((key, i) => {
    if (inResult.has(key)) return;
    let at = -1;
    for (let j = i - 1; j >= 0; j -= 1) {
      const idx = result.indexOf(previous[j]!);
      if (idx >= 0) {
        at = idx;
        break;
      }
    }
    result.splice(at + 1, 0, key);
    inResult.add(key);
  });
  return result.slice(0, NAV_ORDER_MAX_KEYS);
}

/** True when the order is the same as the default (so there is nothing to reset). */
export function isDefaultNavOrder(defaultKeys: readonly string[], saved: readonly string[] | null | undefined): boolean {
  const applied = applyNavOrder(defaultKeys, saved);
  return applied.every((key, i) => key === defaultKeys[i]);
}

/**
 * Put the rows of a list that has section breaks into the person's order. `keyOf` returns a
 * row's key, or null for a break. A break stays only while every row of the sections above it
 * still comes before every row of the sections below it; once the person mixes the sections, the
 * gap would sit in a random place, so it is left out.
 */
export function orderSectionedEntries<T>(
  entries: readonly T[],
  keyOf: (entry: T) => string | null,
  saved: readonly string[] | null | undefined,
): T[] {
  if (!saved || saved.length === 0) return [...entries];
  const rows: Array<{ entry: T; key: string; section: number }> = [];
  const breaks: Array<{ entry: T; after: number }> = [];
  let section = 0;
  for (const entry of entries) {
    const key = keyOf(entry);
    if (key === null) {
      breaks.push({ entry, after: section });
      section += 1;
    } else {
      rows.push({ entry, key, section });
    }
  }
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const ordered = applyNavOrder(
    rows.map((row) => row.key),
    saved,
  ).map((key) => byKey.get(key)!);

  const out: T[] = [];
  ordered.forEach((row, i) => {
    out.push(row.entry);
    const before = ordered.slice(0, i + 1);
    const after = ordered.slice(i + 1);
    if (after.length === 0) return;
    for (const brk of breaks) {
      // The break between section `after` and the next one: everything above is at or before
      // that section, everything below is after it, and the row just above is its last row.
      const clean =
        before.every((r) => r.section <= brk.after) && after.every((r) => r.section > brk.after) && row.section === brk.after;
      if (clean) out.push(brk.entry);
    }
  });
  return out;
}
