import { canOpen, type AccessHolder } from '@/lib/access/effective';

/**
 * ONE HOME (docs/specs/access-control/ONE-APP.md, P5). The Home page is one board of cards. Every
 * staff person gets the same set of cards to choose from; each card belongs to one access module,
 * and a person sees a card only when they hold that module. The default layout per role decides
 * which cards come first, so each role starts close to the home it had.
 */
export type HomeWidgetId =
  | 'firm_pulse'
  | 'my_day'
  | 'escalations'
  | 'top_risks'
  | 'clients'
  | 'practice_areas'
  | 'team_load'
  | 'compliance_month'
  | 'board_meetings'
  | 'team_todos';

export interface HomeWidgetDef {
  id: HomeWidgetId;
  title: string;
  /** The access module that must be open to see this card; null means every staff person. */
  module: string | null;
  /** Main column (wide) or side column (narrow). */
  column: 'main' | 'side';
}

export const HOME_WIDGETS: readonly HomeWidgetDef[] = [
  { id: 'firm_pulse', title: 'Firm practice', module: 'firm_health', column: 'main' },
  { id: 'my_day', title: 'My day', module: null, column: 'main' },
  { id: 'clients', title: 'Clients', module: 'clients', column: 'main' },
  { id: 'practice_areas', title: 'Practice areas', module: 'firm_health', column: 'main' },
  { id: 'escalations', title: 'Escalations', module: 'firm_health', column: 'side' },
  { id: 'top_risks', title: 'Top risks', module: 'risks', column: 'side' },
  { id: 'team_load', title: 'Team load', module: 'firm_health', column: 'side' },
  { id: 'compliance_month', title: 'Compliances this month', module: 'compliances', column: 'side' },
  { id: 'board_meetings', title: 'Board meetings', module: 'board_meetings', column: 'side' },
  { id: 'team_todos', title: 'Team todos', module: 'people', column: 'side' },
];

export type HomeRole = 'super_admin' | 'admin' | 'manager' | 'intern';

/**
 * The cards each role starts with, in order. A person never sees a card whose module they do not
 * hold, whatever the layout says, so a layout can name a card a role does not have by default:
 * it shows up as soon as the owner ticks that box.
 */
export const DEFAULT_HOME_LAYOUTS: Record<HomeRole, readonly HomeWidgetId[]> = {
  super_admin: ['firm_pulse', 'my_day', 'clients', 'practice_areas', 'escalations', 'top_risks', 'team_load', 'compliance_month', 'board_meetings'],
  admin: ['firm_pulse', 'my_day', 'clients', 'escalations', 'top_risks', 'compliance_month', 'board_meetings', 'team_todos'],
  manager: ['my_day', 'clients', 'top_risks', 'compliance_month', 'board_meetings', 'team_todos'],
  intern: ['my_day', 'clients', 'compliance_month'],
};

const BY_ID = new Map(HOME_WIDGETS.map((w) => [w.id, w]));

export function isHomeRole(role: string | null | undefined): role is HomeRole {
  return role === 'super_admin' || role === 'admin' || role === 'manager' || role === 'intern';
}

/** The cards a person sees, in layout order: their own layout when they have one, else their role's. */
export function homeWidgetsFor(holder: AccessHolder | null, layout?: readonly string[] | null): HomeWidgetDef[] {
  if (!holder || !isHomeRole(holder.role)) return [];
  // An empty saved layout means the person hid every card; only no layout means the role's default.
  const order = layout ?? DEFAULT_HOME_LAYOUTS[holder.role];
  const out: HomeWidgetDef[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const def = BY_ID.get(id as HomeWidgetId);
    if (!def || seen.has(id)) continue;
    seen.add(id);
    if (def.module === null || canOpen(holder, def.module)) out.push(def);
  }
  return out;
}

/** Every card the person could add to their board (they hold its module), in catalog order. */
export function availableHomeWidgets(holder: AccessHolder | null): HomeWidgetDef[] {
  if (!holder || !isHomeRole(holder.role)) return [];
  return HOME_WIDGETS.filter((w) => w.module === null || canOpen(holder, w.module));
}

/**
 * The Home switch. The new board is off until the person turns it on, so day one is unchanged.
 * The choice is kept in this browser.
 */
export const HOME_SWITCH_KEY = 'vcfo.home.board';
