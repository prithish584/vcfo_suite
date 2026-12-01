/**
 * MIS — how each of the dashboard's three sections is drawn (owner, 1 Dec 2026). Every section has
 * its own "View as" menu: a bar graph, a donut chart or a crypto line (the line that turns green
 * where it rises and red where it falls). The Excel and PDF exports draw the same sections the
 * same way, so the choice travels to the export route as `?views=org:line,clients:bar,lines:donut`.
 * The choice is a per-viewer convenience kept in the browser; nothing about it is stored.
 */

export type MisChartKind = 'bar' | 'donut' | 'line';
export type MisSectionKey = 'org' | 'clients' | 'lines';
export type MisViews = Record<MisSectionKey, MisChartKind>;

export const CHART_KINDS: Array<{ kind: MisChartKind; label: string }> = [
  { kind: 'bar', label: 'Bar graph' },
  { kind: 'donut', label: 'Donut chart' },
  { kind: 'line', label: 'Crypto line' },
];

export const SECTION_KEYS: MisSectionKey[] = ['org', 'clients', 'lines'];

export const DEFAULT_VIEWS: MisViews = { org: 'line', clients: 'bar', lines: 'donut' };

const isKind = (v: string | undefined): v is MisChartKind => v === 'bar' || v === 'donut' || v === 'line';

/** "org:line,clients:bar,lines:donut" → the views; anything missing or unknown keeps its default. */
export function parseViews(param: string | null | undefined): MisViews {
  const out: MisViews = { ...DEFAULT_VIEWS };
  for (const part of (param ?? '').split(',')) {
    const [key, kind] = part.split(':').map((s) => s.trim());
    if ((SECTION_KEYS as string[]).includes(key) && isKind(kind)) out[key as MisSectionKey] = kind;
  }
  return out;
}

export function viewsParam(v: MisViews): string {
  return SECTION_KEYS.map((k) => `${k}:${v[k]}`).join(',');
}

export function chartKindLabel(kind: MisChartKind): string {
  return CHART_KINDS.find((c) => c.kind === kind)?.label ?? kind;
}
