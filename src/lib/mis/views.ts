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
export const VIEW_OPTIONS: { [K in MisSectionKey]: Array<{ key: MisViews[K]; label: string }> } = {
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

export const DEFAULT_VIEWS: MisViews = { org: 'composition', clients: 'cost', lines: 'revenue' };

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
