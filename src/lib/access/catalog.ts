/**
 * Access control catalog (docs/specs/access-control/PLAN.md). This is the one list of every staff
 * module, the actions each module has, the lowest level that may hold each action, and the boxes a
 * system role ticks by default. The sidebar, the page gate, the API gate and the admin screens all
 * read this list, so a new module is added here once.
 *
 * Words used in this file:
 *  - module:     one area of the app, for example MIS or Receivables.
 *  - action:     what a person may do inside a module (view, create, edit, approve, delete, export).
 *                Create is Zoho's "Create" box: make a new record. Every module with Edit has it,
 *                unless the module is one settings page (`noCreate`). It starts ticked wherever
 *                Edit is ticked, so the default profiles give exactly the access of before.
 *  - key:        `<module>.<action>`, for example `mis.view`. Code checks keys, never role names.
 *  - level:      the person's database role (`admin`, `manager`, `intern`). It decides whose clients
 *                they see (the data scope), and it caps the boxes that can work for them.
 *  - profile:    a named set of keys ("Project lead", "MIS viewer"), as in Zoho. Stored in
 *                `access_roles`; the code still calls it an access role.
 *  - role:       Zoho's word for whose records a person sees. Here it is the level above.
 *
 * "Today", "Work", notifications, profile and settings are always on for staff and are not modules.
 * The super admin has every key. Clients, client partners and developers are outside this catalog;
 * their own guards keep them in their own areas.
 */

export const ACCESS_ACTIONS = ['view', 'create', 'edit', 'approve', 'delete', 'export'] as const;
export type AccessAction = (typeof ACCESS_ACTIONS)[number];

export const ACCESS_LEVELS = ['intern', 'manager', 'admin'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export const ACCESS_ACTION_LABEL: Record<AccessAction, string> = {
  view: 'View',
  create: 'Create',
  edit: 'Edit',
  approve: 'Approve',
  delete: 'Delete',
  export: 'Export',
};

export const ACCESS_LEVEL_LABEL: Record<AccessLevel, string> = {
  intern: 'Assigned clients',
  manager: 'Team clients',
  admin: 'Whole firm',
};

export const ACCESS_GROUPS = [
  { id: 'clients', label: 'Clients' },
  { id: 'practice', label: 'Practice work' },
  { id: 'finance', label: 'Finance' },
  { id: 'agents', label: 'Agents' },
  { id: 'communication', label: 'Communication' },
  { id: 'knowledge', label: 'Knowledge' },
  { id: 'reports', label: 'Reports' },
  { id: 'overview', label: 'Firm overview' },
  { id: 'firm', label: 'Firm admin' },
] as const;
export type AccessGroupId = (typeof ACCESS_GROUPS)[number]['id'];

/** Which HTTP methods an API rule covers. `write` is POST, PUT and PATCH; `any` is every method. */
export type ApiMethods = 'any' | 'read' | 'write' | 'delete' | 'nonread';

/**
 * One API rule. `pattern` matches the request path (no query). `action` is the key's action; `auto`
 * means GET/HEAD = view, DELETE = delete (or edit when the module has no delete), others = edit.
 */
export interface ApiRule {
  pattern: RegExp;
  methods?: ApiMethods;
  action?: AccessAction | 'auto';
}

export interface AccessModule {
  id: string;
  label: string;
  group: AccessGroupId;
  /** One short line for the admin screen. */
  hint?: string;
  /** Money, salaries or firm control. Shown with a lock in the admin screen. */
  sensitive?: boolean;
  /** Each action this module has, with the lowest level that may hold it. */
  actions: Partial<Record<AccessAction, AccessLevel>>;
  /** Default actions for each system role. A missing level means none. */
  defaults: Partial<Record<AccessLevel, AccessAction[]>>;
  /** Page segments under `/app/<role base>/` that belong to this module. */
  pages?: string[];
  /** API paths that belong to this module. The first matching rule in the catalog wins. */
  api?: ApiRule[];
  /** Only this other key can make this module useful (MIS profitability needs MIS view). */
  needs?: string;
  /** One settings page with nothing to make new: the module gets no Create box. */
  noCreate?: boolean;
}

const ALL: AccessLevel = 'intern';
const MGR: AccessLevel = 'manager';
const ADM: AccessLevel = 'admin';

const V: AccessAction[] = ['view'];
const VE: AccessAction[] = ['view', 'edit'];

/** Engagement sub-routes that belong to incorporation (the client record's incorporation tabs). */
const INCORPORATION_SUBROUTES =
  'checklist|board-resolution|dir-2|doc-pack|incorporation-docs|spice-attachments|field-states|expected-coi|assist-profile|step-timings|milestone-documents';

const RAW_MODULES: readonly AccessModule[] = [
  /* ---------- Clients ---------- */
  {
    id: 'clients',
    label: 'Clients and projects',
    group: 'clients',
    hint: 'Client list and each client record',
    actions: { view: ALL, edit: ALL, delete: ADM },
    defaults: { intern: VE, manager: VE, admin: ['view', 'edit', 'delete'] },
    pages: ['projects', 'clients', 'engagements'],
    api: [
      { pattern: /^\/api\/engagements$/, methods: 'write', action: 'create' },
      { pattern: /^\/api\/engagements\/[^/]+$/, methods: 'delete', action: 'delete' },
      { pattern: /^\/api\/admin\/projects(\/|$)/, methods: 'nonread' },
    ],
  },
  {
    id: 'onboarding',
    label: 'Onboarding',
    group: 'clients',
    hint: 'SharePoint client folders and CSV import',
    actions: { view: MGR, edit: MGR },
    defaults: { manager: VE, admin: VE },
    pages: ['onboarding'],
    api: [{ pattern: /^\/api\/onboarding(\/|$)/ }, { pattern: /^\/api\/engagements\/[^/]+\/onboarding(\/|$)/ }],
  },
  {
    id: 'requests',
    label: 'Requests',
    group: 'clients',
    hint: 'What each client still owes',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    pages: ['requests'],
    api: [{ pattern: /^\/api\/request-lists(\/|$)/ }],
  },
  {
    id: 'approvals',
    label: 'Approvals',
    group: 'clients',
    hint: 'Change requests waiting for a decision',
    actions: { view: MGR, approve: MGR },
    defaults: { manager: ['view', 'approve'], admin: ['view', 'approve'] },
    pages: ['approvals'],
    api: [{ pattern: /^\/api\/approvals(\/|$)/, action: 'view' }],
  },

  {
    id: 'credentials',
    label: 'Client credentials',
    group: 'clients',
    hint: 'Saved portal passwords, PAN and TAN, and directors’ KYC on each client’s Credentials page',
    sensitive: true,
    // A box, not a page: the credentials workbook reads it (src/lib/access/credentials-box.ts).
    // Every staff profile ticks it by default, which is exactly who saw and changed them before.
    noCreate: true,
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
  },

  /* ---------- Practice work ---------- */
  {
    id: 'incorporation',
    label: 'Incorporation',
    group: 'practice',
    hint: 'SPICe+ Part A and B, board resolutions, documents',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    pages: ['incorporation'],
    api: [
      { pattern: /^\/api\/practice\/incorporation(\/|$)/ },
      { pattern: /^\/api\/checklist-index(\/|$)/ },
      { pattern: /^\/api\/milestone-documents(\/|$)/ },
      { pattern: new RegExp(`^/api/engagements/[^/]+/(${INCORPORATION_SUBROUTES})(/|$)`) },
    ],
  },
  {
    id: 'company_setup',
    label: 'Company setup forms',
    group: 'practice',
    hint: 'Fill and submit the company setup steps the client also fills (SPICe+ details)',
    // A box inside Incorporation, not a page: the checklist reads it (src/lib/access/company-setup.ts).
    noCreate: true,
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: V, admin: V },
  },
  {
    id: 'registrations',
    label: 'Registrations',
    group: 'practice',
    hint: 'GST, PAN, TAN and other registrations',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    pages: ['registrations'],
    api: [
      { pattern: /^\/api\/registrations(\/|$)/ },
      { pattern: /^\/api\/engagements\/[^/]+\/(gst-registration|registration-login)(\/|$)/ },
    ],
  },
  {
    id: 'compliances',
    label: 'Compliances',
    group: 'practice',
    hint: 'Calendar, compliances, filings and expiries',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    pages: ['compliance', 'compliances'],
    api: [
      { pattern: /^\/api\/compliances(\/|$)/ },
      { pattern: /^\/api\/filings(\/|$)/ },
      { pattern: /^\/api\/obligations(\/|$)/ },
      { pattern: /^\/api\/compliance-checklist(\/|$)/ },
      { pattern: /^\/api\/compliance-inputs(\/|$)/ },
      { pattern: /^\/api\/expiries(\/|$)/ },
      { pattern: /^\/api\/engagements\/[^/]+\/obligations(\/|$)/ },
      { pattern: /^\/api\/statutory-calendar(\/|$)/, methods: 'nonread' },
    ],
  },
  {
    id: 'labour_registers',
    label: 'Labour registers',
    group: 'practice',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    pages: ['labour-registers'],
    api: [{ pattern: /^\/api\/labour-registers(\/|$)/ }],
  },
  {
    id: 'board_meetings',
    label: 'Board meetings',
    group: 'practice',
    hint: 'Notices, agendas and minutes',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    api: [{ pattern: /^\/api\/board-meetings(\/|$)/ }, { pattern: /^\/api\/agenda-library(\/|$)/ }],
  },
  {
    id: 'gst_returns',
    label: 'GST returns',
    group: 'practice',
    hint: 'GSTZen returns and notices',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    api: [{ pattern: /^\/api\/gstzen(\/|$)/ }],
  },

  /* ---------- Finance ---------- */
  {
    id: 'budgets',
    label: 'Budgets',
    group: 'finance',
    sensitive: true,
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    pages: ['budgets'],
    api: [{ pattern: /^\/api\/budgets(\/|$)/ }],
  },
  {
    id: 'mis',
    label: 'MIS',
    group: 'finance',
    hint: 'Monthly P&L, service lines, books and uploads',
    sensitive: true,
    actions: { view: ALL, edit: ALL, export: ALL },
    defaults: { intern: ['view', 'edit', 'export'], manager: ['view', 'edit', 'export'], admin: ['view', 'edit', 'export'] },
    pages: ['mis'],
    api: [
      { pattern: /^\/api\/mis\/books\/[^/]+\/export(\/|$)/, action: 'export' },
      { pattern: /^\/api\/mis(\/|$)/ },
    ],
  },
  {
    id: 'mis_profitability',
    label: 'Profitability',
    group: 'finance',
    hint: 'Client and service line profit in MIS',
    sensitive: true,
    needs: 'mis.view',
    actions: { view: ALL },
    defaults: { intern: V, manager: V, admin: V },
  },
  {
    id: 'mis_salaries',
    label: 'Salaries',
    group: 'finance',
    hint: 'Salary split and employees in MIS',
    sensitive: true,
    needs: 'mis.view',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    api: [
      { pattern: /^\/api\/mis\/books\/[^/]+\/employees(\/|$)/ },
      { pattern: /^\/api\/mis\/employees(\/|$)/ },
    ],
  },
  {
    id: 'receivables',
    label: 'Receivables',
    group: 'finance',
    hint: 'Invoices, follow-ups and share links',
    sensitive: true,
    actions: { view: ALL, edit: ALL, delete: ALL, export: ALL },
    defaults: {
      intern: ['view', 'edit', 'delete', 'export'],
      manager: ['view', 'edit', 'delete', 'export'],
      admin: ['view', 'edit', 'delete', 'export'],
    },
    pages: ['receivables'],
    api: [{ pattern: /^\/api\/receivables\/(?!partner(\/|$))/ }, { pattern: /^\/api\/receivables$/ }],
  },

  /* ---------- Agents ---------- */
  {
    id: 'agent_runs',
    label: 'Agent runs',
    group: 'agents',
    hint: 'Live portal browser and card robots',
    actions: { view: ALL, edit: ALL },
    defaults: { intern: VE, manager: VE, admin: VE },
    pages: ['assist-runs', 'live-portal', 'agents'],
    api: [
      { pattern: /^\/api\/agent-runs(\/|$)/ },
      { pattern: /^\/api\/live-browser\/(?!callback(\/|$))/ },
      { pattern: /^\/api\/card-agents(\/|$)/ },
      { pattern: /^\/api\/firm-agents(\/|$)/ },
      { pattern: /^\/api\/engagements\/[^/]+\/assist-runs(\/|$)/ },
    ],
  },
  {
    id: 'agent_results',
    label: 'Agent results',
    group: 'agents',
    actions: { view: ADM },
    defaults: { admin: V },
    pages: ['agent-results'],
    api: [{ pattern: /^\/api\/agent-results(\/|$)/ }],
  },
  {
    id: 'agent_settings',
    noCreate: true,
    label: 'Agent settings',
    group: 'agents',
    sensitive: true,
    actions: { view: ADM, edit: ADM },
    defaults: { admin: VE },
    pages: ['agent-settings'],
    api: [{ pattern: /^\/api\/agent-settings(\/|$)/, methods: 'nonread', action: 'edit' }],
  },

  /* ---------- Communication ---------- */
  {
    id: 'email',
    label: 'Email',
    group: 'communication',
    hint: 'The Outlook mailbox page',
    actions: { view: ALL },
    defaults: { intern: V, manager: V, admin: V },
    pages: ['mail'],
    api: [{ pattern: /^\/api\/outlook\/groups(\/|$)/ }],
  },
  {
    id: 'email_templates',
    label: 'Email templates',
    group: 'communication',
    actions: { edit: ALL },
    defaults: { intern: ['edit'], manager: ['edit'], admin: ['edit'] },
    api: [{ pattern: /^\/api\/email-templates(\/|$)/, methods: 'nonread', action: 'edit' }],
  },
  {
    id: 'announcements',
    label: 'Announcements',
    group: 'communication',
    actions: { view: ALL, edit: MGR },
    defaults: { intern: V, manager: VE, admin: VE },
    pages: ['announcements'],
    api: [{ pattern: /^\/api\/announcements(\/|$)/, methods: 'nonread', action: 'edit' }],
  },
  {
    id: 'watch',
    label: 'Official updates',
    group: 'communication',
    hint: 'MCA, GST and tax portal updates',
    actions: { view: ALL, edit: MGR },
    defaults: { intern: V, manager: VE, admin: VE },
    pages: ['watch'],
    api: [{ pattern: /^\/api\/watch(\/|$)/ }],
  },

  /* ---------- Knowledge ---------- */
  {
    id: 'vault',
    label: 'Vault',
    group: 'knowledge',
    hint: 'Documents page',
    actions: { view: ALL },
    defaults: { intern: V, manager: V, admin: V },
    pages: ['vault'],
  },
  {
    id: 'knowledge_bank',
    label: 'Knowledge bank',
    group: 'knowledge',
    actions: { view: ALL, edit: MGR },
    defaults: { intern: V, manager: VE, admin: VE },
    pages: ['knowledge-bank'],
    api: [{ pattern: /^\/api\/knowledge-bank(\/|$)/ }],
  },
  {
    id: 'ask',
    label: 'Ask VCFO',
    group: 'knowledge',
    hint: 'The assistant',
    actions: { view: ALL },
    defaults: { intern: V, manager: V, admin: V },
    pages: ['ask'],
    api: [{ pattern: /^\/api\/ask\/(?!admin(\/|$))/, action: 'view' }, { pattern: /^\/api\/ask$/, action: 'view' }],
  },
  {
    id: 'ask_sources',
    label: 'Ask VCFO sources',
    group: 'knowledge',
    actions: { view: ADM, edit: ADM },
    defaults: { admin: VE },
    pages: ['ask-vcfo'],
    api: [{ pattern: /^\/api\/ask\/admin(\/|$)/ }],
  },
  {
    id: 'tools',
    label: 'Lookup tools',
    group: 'knowledge',
    hint: 'MCA and GST lookups page',
    actions: { view: ALL },
    defaults: { intern: V, manager: V, admin: V },
    pages: ['tools'],
  },

  /* ---------- Reports ---------- */
  {
    id: 'analytics',
    label: 'Analytics',
    group: 'reports',
    actions: { view: ALL },
    defaults: { intern: V, manager: V, admin: V },
    pages: ['analytics'],
    api: [{ pattern: /^\/api\/metrics\/analytics(\/|$)/ }],
  },
  {
    id: 'audit_log',
    label: 'Audit log',
    group: 'reports',
    actions: { view: ALL, export: ALL },
    defaults: { intern: ['view', 'export'], manager: ['view', 'export'], admin: ['view', 'export'] },
    pages: ['audit-log'],
    api: [
      { pattern: /^\/api\/exports\/audit-log(\/|$)/, action: 'export' },
      { pattern: /^\/api\/audit-logs(\/|$)/, action: 'view' },
      { pattern: /^\/api\/admin\/audit-logs(\/|$)/, action: 'view' },
    ],
  },

  /* ---------- Firm overview (docs/specs/access-control/ONE-APP.md, P2) ----------
   * These areas were the super admin's own pages. Nobody else holds them by default, so nothing
   * changes on day one. The super admin can now tick them for an admin. Until step P4 (one set of
   * web addresses) the pages still open only under the super admin's menu; the data behind them
   * already follows these boxes. */
  {
    id: 'firm_health',
    label: 'Firm health',
    group: 'overview',
    hint: 'Whole-firm attention, load and practice numbers',
    sensitive: true,
    actions: { view: ADM },
    defaults: {},
    api: [{ pattern: /^\/api\/super\/(overview|insights)(\/|$)/, methods: 'read', action: 'view' }],
  },
  {
    id: 'risks',
    label: 'Risks',
    group: 'overview',
    hint: 'Overdue steps, overdue filings and stuck clients',
    needs: 'firm_health.view',
    actions: { view: ADM },
    defaults: {},
    pages: ['risks'],
  },
  {
    id: 'growth',
    label: 'Growth',
    group: 'overview',
    hint: 'Sales pipeline, demo requests, new work over time',
    sensitive: true,
    needs: 'firm_health.view',
    actions: { view: ADM, edit: ADM },
    defaults: {},
    pages: ['growth'],
    api: [{ pattern: /^\/api\/super\/growth(\/|$)/ }],
  },
  {
    id: 'firm_reports',
    label: 'Partner reports',
    group: 'overview',
    hint: 'The monthly partner report. Saved and scheduled reports stay with the super admin.',
    sensitive: true,
    needs: 'firm_health.view',
    actions: { view: ADM },
    defaults: {},
    pages: ['reports'],
  },

  /* ---------- Firm admin ---------- */
  {
    id: 'people',
    label: 'People',
    group: 'firm',
    hint: 'Create people, managers and project leads',
    sensitive: true,
    actions: { view: MGR, edit: MGR, delete: ADM },
    defaults: { manager: VE, admin: ['view', 'edit', 'delete'] },
    pages: ['people', 'managers', 'team'],
    api: [
      { pattern: /^\/api\/admin\/people(\/|$)/ },
      { pattern: /^\/api\/admin\/(interns|managers)(\/|$)/, methods: 'nonread' },
      { pattern: /^\/api\/people(\/|$)/, methods: 'nonread' },
      { pattern: /^\/api\/(send|resend)-welcome-email(\/|$)/, action: 'edit' },
    ],
  },
  {
    id: 'access',
    label: 'Profiles and roles',
    group: 'firm',
    hint: 'Who sees which module',
    sensitive: true,
    actions: { view: ADM, edit: ADM },
    defaults: { admin: VE },
    // `me` is everyone's own keys; `view-as` checks for a firm admin itself (roles plus).
    api: [{ pattern: /^\/api\/access\/(?!(me|view-as)(\/|$))/ }],
  },
  {
    id: 'firm_settings',
    noCreate: true,
    label: 'Firm settings',
    group: 'firm',
    sensitive: true,
    actions: { view: ADM, edit: ADM },
    defaults: { admin: VE },
    pages: ['firm-settings'],
    api: [{ pattern: /^\/api\/firm-settings$/, methods: 'nonread', action: 'edit' }, { pattern: /^\/api\/firm-settings\/logo(\/|$)/, methods: 'nonread', action: 'edit' }],
  },
  {
    id: 'integrations',
    noCreate: true,
    label: 'Integrations',
    group: 'firm',
    hint: 'Zoho and other firm connections',
    sensitive: true,
    actions: { view: ADM, edit: ADM },
    defaults: { admin: VE },
    api: [
      { pattern: /^\/api\/firm-settings\/integrations(\/|$)/ },
      { pattern: /^\/api\/integrations\/zoho(\/|$)/, methods: 'nonread' },
    ],
  },
];

/**
 * Add the Create box to a module (Zoho's View, Create, Edit, Delete): every module with Edit gets
 * Create at Edit's level, ticked by default wherever Edit is, so no default profile changes.
 */
function withCreate(m: AccessModule): AccessModule {
  if (m.noCreate || !m.actions.edit || m.actions.create) return m;
  const defaults: AccessModule['defaults'] = {};
  for (const level of ACCESS_LEVELS) {
    const list = m.defaults[level];
    if (!list) continue;
    defaults[level] = list.includes('edit') ? ACCESS_ACTIONS.filter((a) => a === 'create' || list.includes(a)) : list;
  }
  return { ...m, actions: { ...m.actions, create: m.actions.edit }, defaults };
}

export const ACCESS_MODULES: readonly AccessModule[] = RAW_MODULES.map(withCreate);

export const ACCESS_MODULE_BY_ID: ReadonlyMap<string, AccessModule> = new Map(ACCESS_MODULES.map((m) => [m.id, m]));

const LEVEL_RANK: Record<AccessLevel, number> = { intern: 1, manager: 2, admin: 3 };

/** True when a person at `level` may hold an action that needs `min`. */
export function levelAllows(level: AccessLevel, min: AccessLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[min];
}

/**
 * Zoho profiles (Z4): the profile decides, not the role. The level written in a module's `actions`
 * is now only the lowest role that held that box before profiles decided everything (the "legacy
 * level"). It is still used when a person's keys are not loaded, and by the parity test.
 *
 * Only the modules below keep a hard level. Profiles and roles (`access`) and People (`people`: add
 * people, change roles, delete a person) can raise a person's own power. The firm admin screens
 * (Firm health, Risks, Partner reports, Agent settings, Ask VCFO sources, Firm settings and
 * Integrations) still read whole-firm staff lists and settings in code that only firm admins may
 * call; so do Approvals, Watch and Delete a client, whose code still checks the role. Each opens to
 * other roles once its own code reads the box (a later PR). Every other box can be given
 * to anyone at any role. The role still decides whose clients the person sees.
 */
export const LEVEL_CAPPED_MODULES: ReadonlySet<string> = new Set([
  'access',
  'people',
  'firm_health',
  'risks',
  'firm_reports',
  'agent_settings',
  'ask_sources',
  'firm_settings',
  'integrations',
  'approvals',
  'watch',
]);

/** Single boxes that keep their level inside an open module (delete a client still checks firm-admin code). */
export const LEVEL_CAPPED_KEYS: ReadonlySet<string> = new Set(['clients.delete']);

/** The lowest role that may hold this action today: the legacy level for a capped module, else any. */
export function levelCapFor(mod: AccessModule, action: AccessAction): AccessLevel | null {
  const legacy = mod.actions[action];
  if (!legacy) return null;
  return LEVEL_CAPPED_MODULES.has(mod.id) || LEVEL_CAPPED_KEYS.has(`${mod.id}.${action}`) ? legacy : 'intern';
}

/**
 * Open modules whose screens show whole-firm data, whoever opens them (no team or client scope).
 * The admin screen tags these boxes "Whole firm", so a tick for a manager or a lead is a clear choice.
 */
export const FIRM_WIDE_MODULES: ReadonlySet<string> = new Set(['growth']);

export function isAccessLevel(value: unknown): value is AccessLevel {
  return typeof value === 'string' && (ACCESS_LEVELS as readonly string[]).includes(value);
}

export function accessKey(moduleId: string, action: AccessAction): string {
  return `${moduleId}.${action}`;
}

/** Every key the catalog knows, in catalog order. */
export const ALL_ACCESS_KEYS: readonly string[] = ACCESS_MODULES.flatMap((m) =>
  ACCESS_ACTIONS.filter((a) => m.actions[a]).map((a) => accessKey(m.id, a)),
);

const KEY_SET = new Set(ALL_ACCESS_KEYS);

export function isAccessKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_SET.has(value);
}

/** Split a key into its module and action, or null for an unknown key. */
export function parseAccessKey(key: string): { module: AccessModule; action: AccessAction } | null {
  if (!KEY_SET.has(key)) return null;
  const dot = key.lastIndexOf('.');
  const mod = ACCESS_MODULE_BY_ID.get(key.slice(0, dot));
  return mod ? { module: mod, action: key.slice(dot + 1) as AccessAction } : null;
}

/** The keys a system role ticks by default, in catalog order. */
export function defaultKeysFor(level: AccessLevel): string[] {
  return ACCESS_MODULES.flatMap((m) => (m.defaults[level] ?? []).map((a) => accessKey(m.id, a)));
}

/** The names of the three system roles. Their keys live in `access_roles` and can be edited. */
export const SYSTEM_ROLE_NAME: Record<AccessLevel, string> = {
  admin: 'Admin',
  manager: 'Manager',
  intern: 'Project lead',
};

/**
 * Zoho profiles (Z5): boxes in plain words for an audit summary, for example
 * "gave Growth: View, Edit; took Announcements: Edit". Empty when nothing changed.
 */
export function describeBoxChange(gained: readonly string[], lost: readonly string[]): string {
  const words = (keys: readonly string[]) => {
    const byModule = new Map<string, string[]>();
    for (const key of keys) {
      const parsed = parseAccessKey(key);
      if (!parsed) continue;
      const list = byModule.get(parsed.module.label) ?? [];
      list.push(ACCESS_ACTION_LABEL[parsed.action]);
      byModule.set(parsed.module.label, list);
    }
    return [...byModule].map(([label, actions]) => `${label}: ${actions.join(', ')}`).join('; ');
  };
  const parts: string[] = [];
  if (gained.length) parts.push(`gave ${words(gained)}`);
  if (lost.length) parts.push(`took ${words(lost)}`);
  return parts.join('; ');
}
