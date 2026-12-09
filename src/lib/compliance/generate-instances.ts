import { addDays, addMonths, endOfMonth, startOfMonth } from 'date-fns';

import {
  defaultAgmDateForFy,
  getFyPeriods,
  parseIso,
  toIso,
} from '@/lib/compliance/fy-periods';
import { monthPeriodLabel } from '@/lib/compliance/month-labels';
import { planObligations, type ObligationParams, type ObligationProfile } from '@/lib/compliance/obligation-profile';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import type {
  ComplianceInstance,
  ComplianceObligation,
  ComplianceStatus,
  DueRule,
  EngagementComplianceTriggers,
  EntityLegalForm,
  FyPeriod,
} from '@/lib/compliance/types';

const HORIZON_MONTHS = 24;
// How far back to surface already-due filings. Prevents an engagement whose
// incorporation/registration dates are years in the past from generating a
// decade of "overdue" instances (UX noise + unbounded storage).
// A project with a track-from month (`trackFrom`) uses that month instead.
const PAST_HORIZON_MONTHS = 12;

function triggerDate(
  obligation: ComplianceObligation,
  triggers: EngagementComplianceTriggers,
  assumeRegistered = false,
): string | null {
  const own = registrationDate(obligation, triggers);
  if (own !== undefined) {
    // Until a registration has its date, `assumeRegistered` starts its filings with the company.
    return own ?? (assumeRegistered ? triggers.incorporationDate ?? null : null);
  }
  switch (obligation.triggerType) {
    case 'fy_end':
    case 'incorporation':
      return triggers.incorporationDate ?? null;
    case 'fixed_annual':
      return triggers.incorporationDate ?? '2000-01-01';
    case 'event':
    case 'manual':
      return null;
    default:
      return null;
  }
}

/** The registration date an obligation starts from; undefined when it is not registration-led. */
function registrationDate(
  obligation: ComplianceObligation,
  triggers: EngagementComplianceTriggers,
): string | null | undefined {
  switch (obligation.triggerType) {
    case 'gst_registration':
      return triggers.gstRegistrationDate ?? null;
    case 'tds_liability':
      return triggers.tdsLiabilityStartDate ?? triggers.tanRegistrationDate ?? null;
    case 'pf_registration':
      return triggers.pfRegistrationDate ?? null;
    case 'esi_registration':
      return triggers.esiRegistrationDate ?? null;
    case 'pt_registration':
      return triggers.ptRegistrationDate ?? null;
    default:
      return undefined;
  }
}

function deriveStatus(dueDate: string, today = new Date()): ComplianceStatus {
  const due = parseIso(dueDate);
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return due < now ? 'overdue' : 'upcoming';
}

function fixedDateInYear(month: number, day: number, year: number): Date {
  return new Date(year, month, day);
}

/** The `nth` day of the month after `periodEnd`, or that month's last day when it is shorter. */
function nthDayNextMonth(periodEnd: Date, nth: number): Date {
  const next = addMonths(startOfMonth(periodEnd), 1);
  return new Date(next.getFullYear(), next.getMonth(), Math.min(nth, endOfMonth(next).getDate()));
}

function agmForPeriod(
  fy: FyPeriod,
  triggers: EngagementComplianceTriggers,
): Date {
  if (triggers.agmDate) return parseIso(triggers.agmDate);
  return defaultAgmDateForFy(fy.end);
}

function pushInstance(
  out: ComplianceInstance[],
  base: Omit<ComplianceInstance, 'id' | 'dueDate' | 'status'>,
  dueDate: Date,
  extra?: Partial<ComplianceInstance>,
): void {
  const iso = toIso(dueDate);
  out.push({
    ...base,
    ...extra,
    id: `${base.engagementId}:${base.obligationId}:${iso}:${extra?.periodLabel ?? ''}`,
    dueDate: iso,
    status: deriveStatus(iso),
  });
}

function generateFixedAnnual(
  obligation: ComplianceObligation,
  rule: Extract<DueRule, { kind: 'fixed-calendar-date' }>,
  input: GeneratorInput,
  out: ComplianceInstance[],
): void {
  // The same anchor as the main loop: with `assumeRegistered`, a registration-led filing such as a
  // TDS quarterly return starts with the company while its registration has no date yet.
  const anchor = triggerDate(obligation, input.triggers, input.assumeRegistered);
  if (!anchor) return;

  const startYear = parseIso(anchor).getFullYear();
  const endYear = input.horizonEnd.getFullYear() + 1;

  for (let year = startYear; year <= endYear; year += 1) {
    const due = fixedDateInYear(rule.month, rule.day, year);
    if (due < parseIso(anchor) || due > input.horizonEnd) continue;
    pushInstance(out, input.base(obligation), due, {
      periodLabel: `${obligation.particular} ${year}`,
    });
  }
}

function generateMonthlyFromAnchor(
  obligation: ComplianceObligation,
  rule: Extract<DueRule, { kind: 'nth-day-next-month' }>,
  anchorIso: string,
  input: GeneratorInput,
  out: ComplianceInstance[],
  params: ObligationParams = {},
): void {
  const anchor = parseIso(anchorIso);
  let periodStart = startOfMonth(anchor);
  // The profile may set another due day, such as a state's professional tax day.
  const day = params.dueDay ?? rule.day;

  while (periodStart <= input.horizonEnd) {
    const periodEnd = endOfMonth(periodStart);
    if (periodEnd >= anchor) {
      const due = nthDayNextMonth(periodEnd, day);
      if (due <= input.horizonEnd) {
        pushInstance(out, input.base(obligation), due, {
          periodStart: toIso(periodStart),
          periodEnd: toIso(periodEnd),
          // The label is part of the row's unique key, so it comes from a fixed table, not the locale.
          periodLabel: monthPeriodLabel(periodStart),
        });
      }
    }
    periodStart = addMonths(periodStart, 1);
  }
}

/** How many months one period of each frequency spans, for the period-based rules. */
const PERIOD_MONTHS: Partial<Record<ComplianceObligation['frequency'], number>> = {
  monthly: 1,
  quarterly: 3,
  'half-yearly': 6,
  annual: 12,
};

type PeriodRule = Extract<DueRule, { kind: 'quarterly-calendar' | 'days-after-period-end' | 'end-of-next-month' }>;

function isPeriodRule(rule: DueRule): rule is PeriodRule {
  return rule.kind === 'quarterly-calendar' || rule.kind === 'days-after-period-end' || rule.kind === 'end-of-next-month';
}

/** The financial year ("FY 2026-27") a period that starts on `start` belongs to. */
function fyLabelOf(start: Date): string {
  const startYear = start.getMonth() >= 3 ? start.getFullYear() : start.getFullYear() - 1;
  return `FY ${startYear}-${String(startYear + 1).slice(-2)}`;
}

/**
 * The label a period carries. It is part of the row's unique key, so it is built from fixed text:
 * "Apr 2026" for a month, "Q1 FY 2026-27" for a quarter, "H1 FY 2026-27" for a half-year and
 * "FY 2026-27" for a year.
 */
function periodLabelOf(start: Date, months: number, quarterLabel?: string): string {
  if (months === 1) return monthPeriodLabel(start);
  const fy = fyLabelOf(start);
  const index = Math.floor((((start.getMonth() - 3) % 12) + 12) % 12 / months);
  if (months === 3) return `${quarterLabel ?? `Q${index + 1}`} ${fy}`;
  if (months === 6) return `H${index + 1} ${fy}`;
  return fy;
}

/** The due date of one period under a period-based rule. */
function periodDue(rule: PeriodRule, periodStart: Date, periodEnd: Date, quarterIndex: number): Date | null {
  switch (rule.kind) {
    case 'days-after-period-end':
      return addDays(periodEnd, rule.days);
    case 'end-of-next-month':
      return endOfMonth(addMonths(startOfMonth(periodEnd), 1));
    case 'quarterly-calendar': {
      const q = rule.quarters[quarterIndex];
      if (!q) return null;
      // The first date with that month and day on or after the quarter's first day.
      const sameYear = new Date(periodStart.getFullYear(), q.month, q.day);
      return sameYear >= periodStart ? sameYear : new Date(periodStart.getFullYear() + 1, q.month, q.day);
    }
  }
}

/**
 * Periods aligned to the financial year (months, quarters from April, halves from April, years from
 * April), from the one that holds the anchor date up to the horizon. Each period falls due under one
 * of the period-based rules: `quarterly-calendar`, `days-after-period-end` or `end-of-next-month`.
 * A quarterly calendar always uses quarters, whatever the frequency says.
 */
function generateFromPeriods(
  obligation: ComplianceObligation,
  rule: PeriodRule,
  anchorIso: string,
  input: GeneratorInput,
  out: ComplianceInstance[],
): void {
  const months = rule.kind === 'quarterly-calendar' ? 3 : PERIOD_MONTHS[obligation.frequency];
  if (!months) return;
  const anchor = parseIso(anchorIso);
  // Step back to the start of the financial-year-aligned period that holds the anchor.
  const offset = (((anchor.getMonth() - 3) % months) + months) % months;
  let periodStart = startOfMonth(addMonths(anchor, -offset));

  while (periodStart <= input.horizonEnd) {
    const periodEnd = endOfMonth(addMonths(periodStart, months - 1));
    const quarterIndex = Math.floor((((periodStart.getMonth() - 3) % 12) + 12) % 12 / 3);
    const due = periodDue(rule, periodStart, periodEnd, quarterIndex);
    if (due && periodEnd >= anchor && due <= input.horizonEnd) {
      const quarterLabel = rule.kind === 'quarterly-calendar' ? rule.quarters[quarterIndex]?.label : undefined;
      pushInstance(out, input.base(obligation), due, {
        periodStart: toIso(periodStart),
        periodEnd: toIso(periodEnd),
        periodLabel: periodLabelOf(periodStart, months, quarterLabel),
        ...(months > 1 ? { fyLabel: fyLabelOf(periodStart) } : {}),
      });
    }
    periodStart = addMonths(periodStart, months);
  }
}

function generateFyEnd(
  obligation: ComplianceObligation,
  rule: DueRule,
  input: GeneratorInput,
  out: ComplianceInstance[],
): void {
  const inc = input.triggers.incorporationDate;
  if (!inc) return;

  const periods = getFyPeriods(inc, input.horizonEnd);

  for (const fy of periods) {
    const fyExtra = { fyLabel: fy.short ? `${fy.label} (Short)` : fy.label };

    if (rule.kind === 'days-after-fy-end') {
      const due = addDays(fy.end, rule.days);
      if (due <= input.horizonEnd) {
        pushInstance(out, input.base(obligation), due, {
          ...fyExtra,
          periodStart: toIso(fy.start),
          periodEnd: toIso(fy.end),
          periodLabel: `ITR ${fy.label}`,
        });
      }
    } else if (rule.kind === 'days-after-agm') {
      const agm = agmForPeriod(fy, input.triggers);
      const due = addDays(agm, rule.days);
      if (due <= input.horizonEnd) {
        pushInstance(out, input.base(obligation), due, {
          ...fyExtra,
          periodStart: toIso(fy.start),
          periodEnd: toIso(fy.end),
          periodLabel: `${obligation.particular} ${fy.label}`,
        });
      }
    } else if (rule.kind === 'fixed-calendar-date') {
      const due = fixedDateInYear(rule.month, rule.day, fy.end.getFullYear());
      if (due > fy.end && due <= input.horizonEnd) {
        pushInstance(out, input.base(obligation), due, {
          ...fyExtra,
          periodStart: toIso(fy.start),
          periodEnd: toIso(fy.end),
          periodLabel: `${obligation.particular} ${fy.label}`,
        });
      }
    }
  }
}

interface GeneratorInput {
  engagementId: string;
  entityLegalForm: EntityLegalForm;
  triggers: EngagementComplianceTriggers;
  ownerId: string;
  horizonEnd: Date;
  assumeRegistered: boolean;
  base: (obligation: ComplianceObligation) => Omit<ComplianceInstance, 'id' | 'dueDate' | 'status'>;
}

export interface GenerateInstancesInput {
  engagementId: string;
  entityLegalForm: EntityLegalForm;
  triggers: EngagementComplianceTriggers;
  ownerId: string;
  asOfDate?: Date;
  horizonMonths?: number;
  /**
   * Start registration-led filings (GST, TDS, PF, ESI, PT) from the incorporation date while the
   * registration has no date yet, so a new company carries every statutory compliance.
   */
  assumeRegistered?: boolean;
  /**
   * Obligations to leave out, such as the ones the compliance questionnaire rules out. It applies to
   * obligations the profile has no row for; an `include` row overrides it.
   */
  exclude?: (obligationId: string) => boolean;
  /**
   * The project's compliance profile (`engagement_obligations`): obligations switched on or off by
   * hand, from the registrations held or from the tracker, with their settings. Opt-in obligations
   * are generated only with an `include` row. Null or empty keeps today's behaviour. The rules are in
   * `src/lib/compliance/obligation-profile.ts`.
   */
  profile?: ObligationProfile | null;
  /**
   * The first month the calendar tracks (YYYY-MM-DD or YYYY-MM; any day is read as its month), from
   * `engagements.compliance_start_on`. When set it replaces the 12-month look-back:
   *  - a monthly period is kept when it starts in that month or later;
   *  - any other filing is kept when it falls due on or after the first day of the next month.
   * This matches the firm's tracker template, where the sheet for month M holds the work for period
   * M, which falls due in M+1. Null or unset keeps the 12-month look-back.
   */
  trackFrom?: string | null;
}

/** The dates one generator run works between, so the repository reconciles the same window. */
export interface GenerationWindow {
  /** The first day of the first tracked month, or null when the run uses the 12-month look-back. */
  trackFrom: string | null;
  /** The first day of the month twelve months before the as-of date: the old look-back floor. */
  lookBackStart: string;
  /** The last date a generated period may fall due. */
  horizonEnd: string;
  /**
   * The earliest due date reconcile may act on. Rows due before it are history that merely aged out
   * of the window, so they are never removed. With a track-from month it reaches back to the
   * look-back floor as well, so periods generated before the project had a track-from month leave
   * the calendar once the month is set.
   */
  reconcileFrom: string;
}

/** The first day of the month an ISO date ("2026-04-15") or month ("2026-04") names, or null. */
function monthStartOf(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])/.exec((value ?? '').trim());
  return match ? `${match[1]}-${match[2]}-01` : null;
}

/**
 * The window `generateComplianceInstances` works in for the same input. The repository passes
 * `reconcileFrom` and `horizonEnd` to reconcile, so it only removes periods the generator looked at.
 */
export function generationWindow(
  input: Pick<GenerateInstancesInput, 'asOfDate' | 'horizonMonths' | 'trackFrom'>,
): GenerationWindow {
  const asOf = input.asOfDate ?? new Date();
  const lookBackStart = toIso(startOfMonth(addMonths(asOf, -PAST_HORIZON_MONTHS)));
  const trackFrom = monthStartOf(input.trackFrom);
  return {
    trackFrom,
    lookBackStart,
    horizonEnd: toIso(addMonths(asOf, input.horizonMonths ?? HORIZON_MONTHS)),
    reconcileFrom: trackFrom && trackFrom < lookBackStart ? trackFrom : lookBackStart,
  };
}

/** The floor test for one generated row: the track-from rule when a month is set, else the look-back. */
function withinFloor(instance: ComplianceInstance, bounds: GenerationWindow): boolean {
  if (!bounds.trackFrom) return instance.dueDate >= bounds.lookBackStart;
  if (instance.frequency === 'monthly' && instance.periodStart) {
    return instance.periodStart >= bounds.trackFrom;
  }
  return instance.dueDate >= toIso(addMonths(parseIso(bounds.trackFrom), 1));
}

export function generateComplianceInstances(input: GenerateInstancesInput): ComplianceInstance[] {
  const asOf = input.asOfDate ?? new Date();
  const horizonEnd = addMonths(asOf, input.horizonMonths ?? HORIZON_MONTHS);
  const bounds = generationWindow({ ...input, asOfDate: asOf });
  const out: ComplianceInstance[] = [];

  const genInput: GeneratorInput = {
    engagementId: input.engagementId,
    entityLegalForm: input.entityLegalForm,
    triggers: input.triggers,
    ownerId: input.ownerId,
    horizonEnd,
    assumeRegistered: input.assumeRegistered ?? false,
    base: (obligation) => ({
      engagementId: input.engagementId,
      obligationId: obligation.id,
      filing: obligation.particular,
      authority: obligation.authority,
      frequency: obligation.frequency,
      ownerId: input.ownerId,
      penaltyRisk: obligation.penaltyRisk,
    }),
  };

  // The profile decides which obligations run: the legal form, the questionnaire, the opt-in flag,
  // the include and exclude rows and any obligation that replaces another.
  const plan = planObligations(COMPLIANCE_OBLIGATIONS, {
    entityLegalForm: input.entityLegalForm,
    profile: input.profile,
    exclude: input.exclude,
  });

  for (const { obligation, params, dueFrom, dueBefore } of plan) {
    if (obligation.triggerType === 'manual' || obligation.triggerType === 'event') continue;

    const anchor = triggerDate(obligation, input.triggers, input.assumeRegistered);
    if (!anchor && obligation.triggerType !== 'fixed_annual') continue;

    const { dueRule } = obligation;
    const rows: ComplianceInstance[] = [];

    if (obligation.triggerType === 'fy_end') {
      generateFyEnd(obligation, dueRule, genInput, rows);
    } else if (dueRule.kind === 'fixed-calendar-date') {
      generateFixedAnnual(obligation, dueRule, genInput, rows);
    } else if (dueRule.kind === 'nth-day-next-month' && anchor) {
      generateMonthlyFromAnchor(obligation, dueRule, anchor, genInput, rows, params);
    } else if (isPeriodRule(dueRule) && anchor) {
      generateFromPeriods(obligation, dueRule, anchor, genInput, rows);
    }

    // A replaced obligation keeps the periods due before the switch; its successor starts there.
    for (const row of rows) {
      if (dueFrom && row.dueDate < dueFrom) continue;
      if (dueBefore && row.dueDate >= dueBefore) continue;
      out.push(row);
    }
  }

  return out
    .filter((instance) => withinFloor(instance, bounds))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
