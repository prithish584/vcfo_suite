/**
 * MIS — which view each of the dashboard's three sections shows (owner, 2 Dec 2026, from the
 * seniors' reference layout). Every section has a "Chart view" menu of four views. A view changes
 * the chart and the table under it, never the figures behind them: every view reads the same
 * snapshot (src/lib/mis/section-views.ts). The Excel and PDF exports draw each section in the view
 * chosen on screen, so the choice travels to the export route as
 * `?views=org:composition,clients:cost,lines:revenue`. The choice is a per-viewer convenience kept
 * in the browser; nothing about it is stored.
 */

export type MisSectionKey = 'org' | 'clients' | 'lines';

export type OrgView = 'composition' | 'cost' | 'contribution' | 'mvy';
export type ClientView = 'cost' | 'revenue' | 'ebitda' | 'pct';
export type LineView = 'revenue' | 'ebitda' | 'pct' | 'cost';
export type MisViews = { org: OrgView; clients: ClientView; lines: LineView };
export type MisView = MisViews[MisSectionKey];

export const SECTION_KEYS: MisSectionKey[] = ['org', 'clients', 'lines'];

export const SECTION_TITLES: Record<MisSectionKey, string> = {
  org: 'Organisation level',
  clients: 'Client level',
  lines: 'Service line level',
};

/** The menu of each section, in the order the reference shows them. */
export const VIEW_OPTIONS: {
  [K in MisSectionKey]: Array<{ key: MisViews[K]; label: string }>;
} = {
  org: [
    { key: 'composition', label: 'P&L Composition' },
    { key: 'cost', label: 'Cost Structure' },
    { key: 'contribution', label: 'Profit Contribution' },
    { key: 'mvy', label: 'Monthly vs YTD' },
  ],
  clients: [
    { key: 'cost', label: 'Cost by Client' },
    { key: 'revenue', label: 'Revenue by Client' },
    { key: 'ebitda', label: 'EBITDA by Client' },
    { key: 'pct', label: 'Client Profitability %' },
  ],
  lines: [
    { key: 'revenue', label: 'Revenue by Service Line' },
    { key: 'ebitda', label: 'EBITDA by Service Line' },
    { key: 'pct', label: 'Profitability %' },
    { key: 'cost', label: 'Cost by Service Line' },
  ],
};

/**
 * Views no book shows (owner, 10 Dec 2026): the Organisation level keeps only P&L Composition and
 * Monthly vs YTD. They leave the dashboard menu, the PDF, the Excel and the email. A book's own
 * MisSettings.hiddenViews is added on top of this list.
 */
export const FIRM_HIDDEN_VIEWS: Partial<Record<MisSectionKey, string[]>> = {
  org: ['cost', 'contribution'],
};

/**
 * The views each section opens in. Cost by Client and Cost by Service Line open by default (owner,
 * 3 Dec 2026), so their Total cost rows can be compared. The Organisation level opens in P&L
 * Composition, because Cost Structure is no longer shown (owner, 10 Dec 2026).
 */
export const DEFAULT_VIEWS: MisViews = {
  org: 'composition',
  clients: 'cost',
  lines: 'cost',
};

/**
 * A section's menu without the views no book shows (FIRM_HIDDEN_VIEWS) and the views the book hides
 * (MisSettings.hiddenViews, carried on the snapshot). A book that hides every view of a section
 * still gets the full menu.
 */
export function visibleViewOptions<K extends MisSectionKey>(section: K, hidden?: Partial<Record<MisSectionKey, string[]>> | null): Array<{ key: MisViews[K]; label: string }> {
  const all = VIEW_OPTIONS[section] as Array<{ key: MisViews[K]; label: string }>;
  // Typed as strings: without strict null checks an empty `[]` fallback would make TypeScript read the list as `undefined[]`.
  const off: string[] = [...(FIRM_HIDDEN_VIEWS[section] ?? []), ...(hidden?.[section] ?? [])];
  const left = all.filter((o) => !off.includes(o.key));
  return left.length ? left : all;
}

/** The chosen views with any hidden one swapped for the section's default (or first visible) view. */
export function visibleViews(views: MisViews, hidden?: Partial<Record<MisSectionKey, string[]>> | null): MisViews {
  const out = { ...views } as Record<MisSectionKey, string>;
  for (const k of SECTION_KEYS) {
    const menu = visibleViewOptions(k, hidden);
    if (!menu.some((o) => o.key === out[k])) out[k] = menu.some((o) => o.key === DEFAULT_VIEWS[k]) ? DEFAULT_VIEWS[k] : menu[0].key;
  }
  return out as MisViews;
}

export function isSectionKey(v: string | null | undefined): v is MisSectionKey {
  return v === 'org' || v === 'clients' || v === 'lines';
}

/** True when `view` is one of the section's four views. */
export function isViewOf<K extends MisSectionKey>(section: K, view: string | null | undefined): view is MisViews[K] {
  return (VIEW_OPTIONS[section] as Array<{ key: string }>).some((o) => o.key === view);
}

/**
 * "org:composition,clients:cost,lines:revenue" → the views. Anything missing or unknown keeps its
 * default, so a link or a stored choice from before 2 Dec 2026 ("org:line") still works.
 */
export function parseViews(param: string | null | undefined): MisViews {
  const out: MisViews = { ...DEFAULT_VIEWS };
  for (const part of (param ?? '').split(',')) {
    const [key, view] = part.split(':').map((s) => s.trim());
    if (isSectionKey(key) && isViewOf(key, view)) (out as Record<MisSectionKey, string>)[key] = view;
  }
  return out;
}

export function viewsParam(v: MisViews): string {
  return SECTION_KEYS.map((k) => `${k}:${v[k]}`).join(',');
}

export function viewLabel(section: MisSectionKey, view: string): string {
  return (VIEW_OPTIONS[section] as Array<{ key: string; label: string }>).find((o) => o.key === view)?.label ?? view;
}

/* ------------------------------------------------------------------------------------------ */
/* Chart type: how a view is drawn (owner, 2 Dec 2026: "there should be a drop down option of  */
/* choosing different visual forms"). Chart view picks what is measured; chart type how.       */
/* ------------------------------------------------------------------------------------------ */

export type MisChartKind = 'donut' | 'bar' | 'line';
export type MisCharts = Record<MisSectionKey, MisChartKind>;

export const CHART_KIND_LABELS: Record<MisChartKind, string> = {
  donut: 'Donut',
  bar: 'Bar',
  line: 'Line',
};

/**
 * The chart types that suit each view, its natural type first. The profit walk has no donut, and
 * the paired Monthly vs YTD bars have only bars. The margin views offer a donut too (owner, 2 Dec
 * 2026): its slices compare the margins and its labels show each margin, not a share of a whole.
 */
const KINDS: Record<string, MisChartKind[]> = {
  'org:composition': ['donut', 'bar', 'line'],
  'org:cost': ['donut', 'bar', 'line'],
  'org:contribution': ['line', 'bar'],
  'org:mvy': ['bar'],
  'clients:cost': ['donut', 'bar', 'line'],
  'clients:revenue': ['donut', 'bar', 'line'],
  'clients:ebitda': ['bar', 'donut', 'line'],
  'clients:pct': ['bar', 'donut', 'line'],
  'lines:revenue': ['donut', 'bar', 'line'],
  'lines:ebitda': ['bar', 'donut', 'line'],
  'lines:pct': ['bar', 'donut', 'line'],
  'lines:cost': ['donut', 'bar', 'line'],
};

export function chartKindsFor(section: MisSectionKey, view: string): MisChartKind[] {
  return KINDS[`${section}:${view}`] ?? ['bar'];
}

/** The chart type to draw: the chosen one when it suits the view, else the view's natural type. */
export function chartKindFor(section: MisSectionKey, view: string, chosen: MisChartKind | null | undefined): MisChartKind {
  const kinds = chartKindsFor(section, view);
  return chosen && kinds.includes(chosen) ? chosen : kinds[0];
}

const isKind = (v: string | undefined): v is MisChartKind => v === 'donut' || v === 'bar' || v === 'line';

/** "org:bar,clients:donut" → the chosen chart type per section; a section left out has none (natural type). */
export function parseCharts(param: string | null | undefined): Partial<MisCharts> {
  const out: Partial<MisCharts> = {};
  for (const part of (param ?? '').split(',')) {
    const [key, kind] = part.split(':').map((s) => s.trim());
    if (isSectionKey(key) && isKind(kind)) out[key] = kind;
  }
  return out;
}

export function chartsParam(c: Partial<MisCharts>): string {
  return SECTION_KEYS.filter((k) => c[k])
    .map((k) => `${k}:${c[k]}`)
    .join(',');
}

/** The query string the export route reads: each section's view and chart type. */
export function exportQuery(views: MisViews, charts: Partial<MisCharts>): string {
  const q = new URLSearchParams({ views: viewsParam(views) });
  const c = chartsParam(charts);
  if (c) q.set('charts', c);
  return q.toString();
}
