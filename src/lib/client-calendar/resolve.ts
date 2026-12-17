import { BRANCH_FILING_LABEL, branchKey, obligationLevel, stateKey } from '@/lib/branches';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import type { ComplianceObligation } from '@/lib/compliance/types';
import { createAliasLookup } from '@/lib/onboarding/tracker/aliases';
import { keyForDue } from '@/lib/onboarding/tracker/resolve';
import type { AliasRecord } from '@/lib/onboarding/tracker/types';
import type { ClientCalendarRow } from './parse';

/**
 * CLIENT CALENDAR RESOLVE — what each row of a client's calendar workbook is, and how it compares
 * with the client's calendar in the app. Pure: the repository hands in the calendar, the branches
 * and the client team.
 *
 * For every row it:
 *   1. finds the filing through the tracker aliases (firm aliases first, then the default rules),
 *      first by the Compliance name, then by the Act / Area with the name, so "ITR (Audit cases)"
 *      under Income Tax is the income tax return,
 *   2. builds the period key the calendar uses from the due date (`keyForDue`),
 *   3. picks the copy the filing belongs to (`src/lib/branches/levels.ts`): a state-level filing for
 *      a state other than the head office's is that state's copy (`st:KA`), a branch-level one for a
 *      branch other than the head office is that branch's copy (`br:<id>`, matched by name), and
 *      everything else is the company's,
 *   4. compares with the calendar: the same period and copy on the same date is `on_calendar`, on
 *      another date `date_differs`, and no such period is `not_on_calendar`,
 *   5. reads the Owner and Reviewer roles (Partner, Manager, Lead, Client) as people on the client's
 *      team. An owner is set only on a period with no owner that is not filed.
 *
 * An import never moves a due date and never adds a period itself: a missing filing is switched on
 * in the client's compliance profile, and the generator adds its periods.
 */

export type ClientCalendarOutcome =
  | 'on_calendar'
  | 'date_differs'
  | 'not_on_calendar'
  /** Not a filing the calendar tracks: a board meeting, an AGM, an activity, or nothing maps it. */
  | 'not_tracked'
  /** A branch's copy for a branch the Branches tab does not have. */
  | 'no_branch'
  | 'duplicate';

export type TeamRole = 'partner' | 'manager' | 'lead' | 'client';

export interface TeamMember {
  id: string;
  name: string;
}

/** One calendar period as the resolver compares it. */
export interface CalendarPeriod {
  id: string;
  key: string;
  branchKey: string;
  dueDate: string;
  ownerId: string | null;
  status: string;
}

export interface CalendarBranch {
  id: string;
  name: string;
  stateCode: string;
  isHeadOffice: boolean;
}

export interface ResolveClientCalendarOptions {
  firmAliases?: readonly AliasRecord[];
  catalogue?: readonly ComplianceObligation[];
  branches: readonly CalendarBranch[];
  /** The head office's state code from the Branches tab, or null when no head office is marked. */
  homeState: string | null;
  team: Partial<Record<TeamRole, TeamMember | null>>;
  periods: readonly CalendarPeriod[];
}

export interface ResolvedClientCalendarRow {
  rowNumber: number;
  dueOn: string;
  title: string;
  /** Where the filing is owed: "Company", "Karnataka (KA)" or a branch name. */
  place: string;
  obligationId: string | null;
  obligationName: string | null;
  branchKey: string;
  periodKey: string | null;
  instanceId: string | null;
  /** The period's due date in the app, when it differs from the workbook's. */
  calendarDue: string | null;
  ownerRole: TeamRole | null;
  owner: TeamMember | null;
  /** True when applying sets this owner on the period. */
  setsOwner: boolean;
  reviewerRole: TeamRole | null;
  reviewer: TeamMember | null;
  outcome: ClientCalendarOutcome;
  message: string | null;
}

export interface ClientCalendarSummary {
  rows: number;
  counts: Partial<Record<ClientCalendarOutcome, number>>;
  /** Catalogue filings the workbook names that have no period on the calendar: applying switches them on. */
  missingObligations: { obligationId: string; name: string; rows: number }[];
  /** Periods that would get an owner. */
  ownersToSet: number;
  /** The head office state the copies were worked out from. */
  homeState: string | null;
}

export interface ResolvedClientCalendar {
  rows: ResolvedClientCalendarRow[];
  summary: ClientCalendarSummary;
  warnings: { row: number; message: string }[];
}

const ROLE_WORDS: readonly [TeamRole, RegExp][] = [
  ['partner', /^partner/i],
  ['manager', /^manager/i],
  ['lead', /^(lead|project lead|intern)/i],
  ['client', /^client/i],
];

/** The team role a cell names, or null. */
export function teamRoleOf(text: string): TeamRole | null {
  const t = text.trim();
  for (const [role, re] of ROLE_WORDS) if (re.test(t)) return role;
  return null;
}

const nameKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The most common state code among the workbook's head office rows (rows with no branch suffix). */
export function workbookHomeState(rows: readonly ClientCalendarRow[]): string | null {
  const counts = new Map<string, number>();
  for (const r of rows) if (!r.branchCopy && /^[A-Z]{2}$/.test(r.stateCode)) counts.set(r.stateCode, (counts.get(r.stateCode) ?? 0) + 1);
  let best: string | null = null;
  for (const [code, n] of counts) if (!best || n > counts.get(best)!) best = code;
  return best;
}

export function resolveClientCalendarRows(rows: readonly ClientCalendarRow[], options: ResolveClientCalendarOptions): ResolvedClientCalendar {
  const catalogue = options.catalogue ?? COMPLIANCE_OBLIGATIONS;
  const byId = new Map(catalogue.map((o) => [o.id, o] as const));
  const lookup = createAliasLookup(options.firmAliases);
  const sheetHome = workbookHomeState(rows);
  const homeState = options.homeState ?? sheetHome;
  const warnings: { row: number; message: string }[] = [];
  if (options.homeState && sheetHome && options.homeState !== sheetHome) {
    warnings.push({
      row: 0,
      message: `The workbook's head office is in ${sheetHome}, but the Branches tab has it in ${options.homeState}. Copies are worked out from the Branches tab.`,
    });
  }
  const branches = new Map(options.branches.map((b) => [nameKey(b.name), b] as const));
  const periods = new Map<string, CalendarPeriod>(options.periods.map((p) => [`${p.key}#${p.branchKey}`, p]));
  const seen = new Set<string>();
  const ownerSet = new Set<string>();

  const out: ResolvedClientCalendarRow[] = rows.map((row) => {
    const ownerRole = teamRoleOf(row.owner);
    const reviewerRole = teamRoleOf(row.reviewer);
    const owner = ownerRole ? options.team[ownerRole] ?? null : null;
    const result: ResolvedClientCalendarRow = {
      rowNumber: row.rowNumber,
      dueOn: row.dueOn!,
      title: row.titleRaw,
      place: 'Company',
      obligationId: null,
      obligationName: null,
      branchKey: '',
      periodKey: null,
      instanceId: null,
      calendarDue: null,
      ownerRole,
      owner,
      setsOwner: false,
      reviewerRole,
      reviewer: reviewerRole ? options.team[reviewerRole] ?? null : null,
      outcome: 'not_tracked',
      message: null,
    };
    if (row.owner && !ownerRole) result.message = `"${row.owner}" is not Partner, Manager, Lead or Client.`;
    else if (ownerRole && !owner) result.message = `The client has no ${ownerRole} on the team, so no owner is set.`;

    // "GSTR-1 (Monthly)": the frequency in brackets hides the form from the alias rules, so try without it.
    const bare = row.title.replace(/\s*\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    let match = lookup({ act: row.title, form: '' });
    if (match.kind === 'none' && bare && bare !== row.title) match = lookup({ act: bare, form: '' });
    if (match.kind === 'none' && row.area) match = lookup({ act: row.area, form: row.title });
    if (match.kind !== 'obligation') {
      result.message =
        match.kind === 'ignore' || match.kind === 'activity'
          ? `Not a filing the calendar tracks${match.note ? `: ${match.note}` : '.'}`
          : 'No filing in VCFO Suite matches this name, so it stays in the workbook only.';
      return result;
    }
    const keyed = keyForDue(match.obligationId, row.dueOn!, row.titleRaw, catalogue);
    const obligation = keyed ? byId.get(keyed.obligationId) : undefined;
    if (!keyed || !obligation) {
      result.message = 'VCFO Suite has no calendar filing for this yet, so it stays in the workbook only.';
      return result;
    }
    result.obligationId = obligation.id;
    result.obligationName = obligation.particular;
    result.periodKey = keyed.key;

    const level = obligationLevel(obligation.id);
    const branch = branches.get(nameKey(row.branch));
    if (level === 'state' && /^[A-Z]{2}$/.test(row.stateCode) && homeState && row.stateCode !== homeState) {
      result.branchKey = stateKey(row.stateCode);
      result.place = row.stateCode;
    } else if (level === 'branch' && row.branchCopy) {
      if (!branch) {
        result.outcome = 'no_branch';
        result.message = `No branch named "${row.branch}" is on the Branches tab. Add it there, then check the file again.`;
        return result;
      }
      if (!branch.isHeadOffice) {
        result.branchKey = branchKey(branch.id);
        result.place = branch.name;
      }
    }

    const slot = `${keyed.key}#${result.branchKey}`;
    if (seen.has(slot)) {
      result.outcome = 'duplicate';
      result.message = 'An earlier row is for the same filing and period, so this one was left out.';
      return result;
    }
    seen.add(slot);

    const period = periods.get(slot);
    if (!period) {
      result.outcome = 'not_on_calendar';
      const label = BRANCH_FILING_LABEL[obligation.id] ?? obligation.particular;
      result.message = result.message ?? `${label} has no period here on the calendar yet.`;
      return result;
    }
    result.instanceId = period.id;
    if (period.dueDate === row.dueOn) result.outcome = 'on_calendar';
    else {
      result.outcome = 'date_differs';
      result.calendarDue = period.dueDate;
    }
    if (owner && !period.ownerId && period.status !== 'filed' && !ownerSet.has(period.id)) {
      result.setsOwner = true;
      ownerSet.add(period.id);
    }
    return result;
  });

  const counts: Partial<Record<ClientCalendarOutcome, number>> = {};
  const missing = new Map<string, { obligationId: string; name: string; rows: number }>();
  for (const r of out) {
    counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
    if (r.outcome === 'not_on_calendar' && r.obligationId) {
      const entry = missing.get(r.obligationId) ?? { obligationId: r.obligationId, name: r.obligationName ?? r.obligationId, rows: 0 };
      entry.rows += 1;
      missing.set(r.obligationId, entry);
    }
  }
  return {
    rows: out,
    warnings,
    summary: {
      rows: out.length,
      counts,
      missingObligations: [...missing.values()].sort((a, b) => a.name.localeCompare(b.name)),
      ownersToSet: ownerSet.size,
      homeState,
    },
  };
}
