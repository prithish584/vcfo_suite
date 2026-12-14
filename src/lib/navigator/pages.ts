import { APP_PAGES, shortAppPathTarget, WORKSPACE_SEGMENTS } from '@/lib/access/app-pages';
import { DATE_RANGE_OPTIONS } from '@/lib/compliance/date-range';

/**
 * The navigator's map of the app (docs/context/notes/ask-navigator.md): the pages a person may open,
 * by short address, with what each page is for and the address options the agent may set.
 *
 * Pure: the server builds the agent's `screen_pages` answer from it, and checks every `screen_open`
 * address with `resolvePagePath` before the browser goes there.
 */

export interface NavPage {
  /** The short address, such as `/app/compliances/filings`. */
  path: string;
  title: string;
  about: string;
  /** Address options the page reads, such as `range=this_month`. */
  params?: string;
}

const RANGE_KEYS = DATE_RANGE_OPTIONS.map((o) => o.key).join(', ');
const RANGE_PARAM = `range=<${RANGE_KEYS}> (custom also takes from=YYYY-MM-DD&to=YYYY-MM-DD)`;
const LINE_PARAM = 'line=<gst, corporate-tax, tds, roc, payroll, fema>';

/** What the main pages are for. Pages not named here still appear, with a title made from the address. */
const GUIDE: Readonly<Record<string, Omit<NavPage, 'path'>>> = {
  home: { title: 'Today', about: 'Home: what needs you today.' },
  work: { title: 'Work', about: 'Tasks across clients, with filters by person, status and due date.' },
  tasks: { title: 'Tasks', about: 'Your tasks, with filters by status and due date.' },
  risks: { title: 'Risks', about: 'Clients and filings at risk.' },
  requests: { title: 'Requests', about: 'Document and information requests to clients.' },
  clients: { title: 'Clients', about: 'Every client, with search; open one for its page.' },
  onboarding: { title: 'Onboarding', about: 'Clients being onboarded and their steps.' },
  approvals: { title: 'Approvals', about: 'Items waiting for approval.' },
  people: { title: 'People', about: 'Staff and their roles.' },
  compliances: { title: 'Compliances', about: 'Compliance overview.', params: LINE_PARAM },
  'compliances/obligations': { title: 'Obligations', about: 'Recurring compliance obligations per client.', params: LINE_PARAM },
  'compliances/calendar': { title: 'Compliance calendar', about: 'Due dates by day, week and month.', params: LINE_PARAM },
  'compliances/filings': {
    title: 'Filings',
    about: 'Filings with due and filed dates. Export menu: "Excel report", "PDF report", "CSV (raw data)" downloads the rows shown.',
    params: `${RANGE_PARAM}; ${LINE_PARAM}`,
  },
  filings: { title: 'Filings', about: 'Filings with due and filed dates, with an Export menu.', params: RANGE_PARAM },
  registrations: { title: 'Registrations', about: 'GST, PF, ESI and other registrations per client.' },
  'labour-registers': { title: 'Labour registers', about: 'Labour law registers per client.' },
  budgets: { title: 'Budgets', about: 'Client budgets; open one to view or export it.' },
  mis: { title: 'MIS', about: 'MIS books and reports per client; open one to view or export it.' },
  receivables: { title: 'Receivables', about: 'Receivable sheets and ageing; open one to export it.' },
  team: { title: 'Team', about: 'Team members and their load.' },
  growth: { title: 'Growth', about: 'Firm growth figures.' },
  reports: { title: 'Reports', about: 'Firm reports.' },
  mail: { title: 'Mail', about: 'Client mail.' },
  documents: { title: 'Documents', about: 'Client document vault, with search and downloads.' },
  vault: { title: 'Documents', about: 'Client document vault, with search and downloads.' },
  analytics: { title: 'Analytics', about: 'Usage and work analytics.' },
  'ask-vcfo/sources': { title: 'Ask VCFO sources', about: 'Sources Ask VCFO answers from.' },
  'audit-log': { title: 'Audit log', about: 'Who did what, when.' },
  'firm-settings': { title: 'Firm settings', about: 'Firm settings.' },
  settings: { title: 'Settings', about: 'Your settings.' },
  notifications: { title: 'Notifications', about: 'Your notifications.' },
  'knowledge-bank': { title: 'Knowledge bank', about: 'Firm knowledge articles.' },
  'tools/gst-lookup': { title: 'GST lookup', about: 'Look up a GSTIN.' },
  incorporation: { title: 'Incorporation', about: 'Company incorporation work.' },
  engagements: { title: 'Engagements', about: 'Client engagements.' },
};

/** Workspaces each role may open, mirrored from the access rules so a role address is checked too. */
const ROLE_BASES: Readonly<Record<string, readonly string[]>> = {
  super_admin: ['super', 'super/practice', 'admin'],
  admin: ['admin'],
  manager: ['manager'],
  intern: ['lead'],
  client: ['client'],
  developer: ['dev'],
};

function titleFrom(page: string): string {
  const words = page.split('/').join(' ').replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Every page the role can open, by short address. Pages that need a record id are left out; open them from a list. */
export function pagesForRole(role: string | null | undefined): NavPage[] {
  if (!role || !ROLE_BASES[role]) return [];
  const seen = new Map<string, NavPage>();
  const candidates = new Set<string>(Object.keys(GUIDE));
  for (const base of ROLE_BASES[role]) {
    for (const page of APP_PAGES[base] ?? []) {
      if (page.includes('[') || page.endsWith('/new') || page.includes('recycle')) continue;
      candidates.add(page);
    }
  }
  for (const page of candidates) {
    const target = shortAppPathTarget(`/app/${page}`, role);
    if (!target || [...seen.values()].some((p) => shortAppPathTarget(p.path, role) === target)) continue;
    const guide = GUIDE[page];
    seen.set(page, { path: `/app/${page}`, title: guide?.title ?? titleFrom(page), about: guide?.about ?? '', ...(guide?.params ? { params: guide.params } : {}) });
  }
  return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** The page map as the agent reads it: one line a page. */
export function pagesText(role: string | null | undefined): string {
  const pages = pagesForRole(role);
  if (pages.length === 0) return 'No pages are open to you here.';
  return pages.map((p) => `${p.path} — ${p.title}${p.about ? `: ${p.about}` : ''}${p.params ? ` Options: ?${p.params}` : ''}`).join('\n');
}

export type ResolvedPage = { ok: true; href: string } | { ok: false; reason: string };

const MAX_PATH = 400;

/**
 * Checks an address the agent wants to open and turns it into the role's own address.
 * Only pages of this app, under `/app`, that the role may open. No other site, no scheme, no `..`.
 */
export function resolvePagePath(path: string, role: string | null | undefined): ResolvedPage {
  const raw = (path ?? '').trim();
  if (!raw) return { ok: false, reason: 'No address given.' };
  if (raw.length > MAX_PATH) return { ok: false, reason: 'The address is too long.' };
  if (!raw.startsWith('/app') || raw.startsWith('//') || /[\\\s]|%2f|%5c|\.\./i.test(raw) || /^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    return { ok: false, reason: 'Only pages of this app can be opened, by an address that starts with /app.' };
  }
  let url: URL;
  try {
    url = new URL(raw, 'https://app.invalid');
  } catch {
    return { ok: false, reason: 'That address cannot be read.' };
  }
  if (url.origin !== 'https://app.invalid') return { ok: false, reason: 'Only pages of this app can be opened.' };
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'app') return { ok: false, reason: 'Only pages under /app can be opened.' };
  // A role address (/app/admin/...) is checked by its short form, so a person never reaches another role's workspace.
  let short = url.pathname;
  if (parts[1] && WORKSPACE_SEGMENTS.has(parts[1])) {
    const skip = parts[1] === 'super' && parts[2] === 'practice' ? 3 : 2;
    const base = parts.slice(1, skip).join('/');
    const allowed = ROLE_BASES[role ?? ''] ?? [];
    if (!allowed.includes(base === 'intern' ? 'lead' : base)) return { ok: false, reason: 'That page is not open to you.' };
    short = ['', 'app', ...parts.slice(skip)].join('/');
  }
  const target = shortAppPathTarget(short, role);
  if (!target) return { ok: false, reason: 'There is no such page for you. Read the page map (screen_pages) for the right address.' };
  return { ok: true, href: `${target}${url.search}` };
}
