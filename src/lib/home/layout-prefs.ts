import type { HomeWidgetId } from './widgets';

/**
 * A person's own Home layout (docs/specs/access-control/ONE-APP.md, P7): which cards, in which
 * order. It is kept in this browser, like the table views (src/lib/ui/table-prefs.ts), behind
 * try/catch, so a private window only means the choice lasts for this page. The access boxes still
 * decide which cards can show; a layout can only choose among them.
 */
const PREFIX = 'vcfo.home.layout.';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The saved layout, or null when the person has not changed theirs. */
export function readHomeLayout(userId: string): string[] | null {
  try {
    const raw = storage()?.getItem(PREFIX + userId);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((x) => typeof x === 'string') ? parsed : null;
  } catch {
    return null;
  }
}

export function writeHomeLayout(userId: string, layout: readonly string[] | null): void {
  try {
    const s = storage();
    if (!s) return;
    if (layout === null) s.removeItem(PREFIX + userId);
    else s.setItem(PREFIX + userId, JSON.stringify(layout));
  } catch {
    /* No storage: the choice lasts for this page only. */
  }
}

/** Move one card up (-1) or down (+1) in the layout. */
export function moveCard(layout: readonly HomeWidgetId[], id: HomeWidgetId, step: -1 | 1): HomeWidgetId[] {
  const out = [...layout];
  const at = out.indexOf(id);
  const to = at + step;
  if (at < 0 || to < 0 || to >= out.length) return out;
  [out[at], out[to]] = [out[to]!, out[at]!];
  return out;
}

export function hideCard(layout: readonly HomeWidgetId[], id: HomeWidgetId): HomeWidgetId[] {
  return layout.filter((x) => x !== id);
}

export function showCard(layout: readonly HomeWidgetId[], id: HomeWidgetId): HomeWidgetId[] {
  return layout.includes(id) ? [...layout] : [...layout, id];
}
