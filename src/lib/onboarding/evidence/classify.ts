import {
  EVIDENCE_FAMILY_RULES,
  EVIDENCE_KIND_RULES,
  WORKING_EXTENSIONS,
  normaliseEvidenceName,
  type EvidenceFamilyRule,
  type EvidenceKindRule,
} from '@/data/evidence-folder-map';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import { fyPeriodKey, monthlyPeriodKey, periodEndKey } from '@/lib/compliance/period-key';
import type { ComplianceObligation } from '@/lib/compliance/types';
import { periodShapeFor } from '@/lib/onboarding/tracker/resolve';
import type { PeriodShape } from '@/lib/onboarding/tracker/types';
import {
  addMonths,
  fyKeyOf,
  fyStartOfMonth,
  gstPortalPeriod,
  halfEndOf,
  lastDayOf,
  monthInFileName,
  parseFyName,
  parseHalfName,
  parseMonthName,
  parseQuarterName,
  quarterEndOf,
  quarterOfMonth,
  trackFromMonthOf,
} from './folder-periods';
import type { EvidenceClassification, EvidenceKind, EvidenceRoute } from './types';

/**
 * EVIDENCE CLASSIFY — which filing, which period and which kind of paper one proof file is.
 *
 * The filing comes from the rules in `src/data/evidence-folder-map.ts`: the file name first, then
 * its folders from the nearest up. The period comes from the dated folders above the file and from
 * its name, in this order:
 *   - a GST portal name such as "GSTR3B_<GSTIN>_042026.pdf" names its return period exactly;
 *   - otherwise the month folder ("1.April" in "5. FY 2026-27" is April 2026), because a date in a
 *     file name is often the payment date, not the period;
 *   - otherwise a month in the file name, then quarter and half-year names, then the year folder.
 * The period key is the one the calendar uses (`src/lib/compliance/period-key.ts`), built with the
 * obligation's period shape from the tracker import, so a proof and a tracker row for the same
 * filing meet on one key.
 *
 * Quarterly and half-yearly returns are often kept in the month they were filed in. When the file
 * names no quarter, the quarter is the latest one that ended by the end of the month folder (a
 * 24Q in "4.July" is Q1), and a note asks the reviewer to check it.
 *
 * Pure: a path in, a classification out. Nothing is matched to the database here.
 */

type CatalogueEntry = Pick<ComplianceObligation, 'id' | 'frequency' | 'triggerType' | 'dueRule'>;

export interface ClassifyEvidenceInput {
  /** The path below the evidence root, with forward slashes, ending in the file name. */
  path: string;
  /** The file name; taken from the path when not given. */
  name?: string;
}

export interface ClassifyEvidenceOptions {
  /** The first month the calendar tracks: "2026-04" or "2026-04-01". */
  trackFrom: string;
  /** The obligation catalogue, for due rules and period shapes. Defaults to the seeded catalogue. */
  catalogue?: readonly CatalogueEntry[];
}

/** What the folders and the file name say about the period. */
export interface EvidencePeriodHints {
  fyStart: number | null;
  /** The month the file is for, "2026-04", and where it came from. */
  month: string | null;
  monthSource: 'portal_name' | 'folder' | 'file_name' | null;
  quarter: number | null;
  half: number | null;
  /** True when the financial year came from the file name rather than a folder. */
  fyFromName: boolean;
}

const withoutExtension = (name: string) => name.replace(/\.[a-z0-9]{1,5}$/i, '');

/** Reads the period hints of a path: folders from the top down, then the file name. */
export function periodHints(path: string): EvidencePeriodHints {
  const parts = path.split('/').filter(Boolean);
  const name = parts.pop() ?? '';
  const bare = withoutExtension(name);
  let fyStart: number | null = null;
  let folderMonth: string | null = null;
  let quarter: number | null = null;
  let half: number | null = null;

  for (const folder of parts) {
    const fy = parseFyName(folder);
    if (fy !== null) {
      fyStart = fy;
      continue;
    }
    const q = parseQuarterName(folder);
    if (q !== null) {
      quarter = q;
      continue;
    }
    const h = parseHalfName(folder);
    if (h !== null) {
      half = h;
      continue;
    }
    const month = parseMonthName(folder, fyStart);
    if (month !== null) {
      folderMonth = month;
      if (fyStart === null) fyStart = fyStartOfMonth(month);
    }
  }

  const nameFy = parseFyName(bare);
  const portal = gstPortalPeriod(name);
  const nameMonth = portal ? null : monthInFileName(bare);
  const month = portal ?? folderMonth ?? nameMonth;
  const monthSource = portal ? 'portal_name' : folderMonth ? 'folder' : nameMonth ? 'file_name' : null;
  return {
    fyStart: nameFy ?? fyStart ?? (month ? fyStartOfMonth(month) : null),
    month,
    monthSource,
    quarter: parseQuarterName(bare) ?? quarter,
    half: parseHalfName(bare) ?? half,
    fyFromName: nameFy !== null,
  };
}

/** The first family rule that matches the file name, then each folder from the nearest up. */
export function familyRuleFor(path: string): EvidenceFamilyRule | null {
  const parts = path.split('/').filter(Boolean);
  const name = normaliseEvidenceName(withoutExtension(parts.pop() ?? ''));
  const texts: Array<{ text: string; scope: 'name' | 'folder' }> = [
    { text: name, scope: 'name' },
    ...parts.reverse().map((folder) => ({ text: normaliseEvidenceName(folder), scope: 'folder' as const })),
  ];
  for (const { text, scope } of texts) {
    for (const rule of EVIDENCE_FAMILY_RULES) {
      if (rule.where !== 'any' && rule.where !== scope) continue;
      if (rule.pattern.test(text)) return rule;
    }
  }
  return null;
}

function kindRuleMatches(rule: EvidenceKindRule, name: string, folders: string[]): boolean {
  if (rule.where !== 'folder' && rule.pattern.test(name)) return true;
  return rule.where !== 'name' && folders.some((folder) => rule.pattern.test(folder));
}

/** The kind of paper: a working, a challan, an acknowledgement, a return or something else. */
export function evidenceKindOf(path: string): EvidenceKind {
  const parts = path.split('/').filter(Boolean);
  const file = parts.pop() ?? '';
  const name = normaliseEvidenceName(withoutExtension(file));
  const folders = parts.map(normaliseEvidenceName);
  const [working, ...rest] = EVIDENCE_KIND_RULES;
  if (working && kindRuleMatches(working, name, folders)) return working.kind;
  for (const rule of rest.filter((r) => r.where !== 'folder')) if (kindRuleMatches(rule, name, folders)) return rule.kind;
  // A spreadsheet whose name says nothing else is a working, wherever it is filed.
  if (WORKING_EXTENSIONS.test(file)) return 'working';
  for (const rule of rest.filter((r) => r.where === 'folder')) if (kindRuleMatches(rule, name, folders)) return rule.kind;
  return 'other';
}

/** The first `month`/`day` (a 0-based month, as the catalogue writes it) on or after `ref`. */
function nextOccurrence(month0: number, day: number, ref: string): string {
  const year = Number(ref.slice(0, 4));
  for (const y of [year, year + 1]) {
    const month = `${y}-${String(month0 + 1).padStart(2, '0')}`;
    const last = Number(lastDayOf(month).slice(8, 10));
    const date = `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
    if (date >= ref) return date;
  }
  return `${year + 1}-${String(month0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The latest of `ends` that is on or before `ref`. */
function latestOnOrBefore(ends: string[], ref: string): string | null {
  const fit = ends.filter((d) => d <= ref).sort();
  return fit.length ? fit[fit.length - 1]! : null;
}

interface PeriodResult {
  key: string;
  start: string | null;
  end: string | null;
  note?: string;
}

/** The quarter end of a file: a named quarter in its year, or the latest quarter ended by the month folder. */
function quarterEndFor(hints: EvidencePeriodHints, containing: boolean): { end: string; note?: string } | null {
  if (hints.quarter !== null && hints.fyStart !== null && (hints.fyFromName || !hints.month)) {
    return { end: quarterEndOf(hints.fyStart, hints.quarter) };
  }
  if (hints.month) {
    if (containing) return { end: quarterEndOf(fyStartOfMonth(hints.month), hints.quarter ?? quarterOfMonth(hints.month)) };
    const monthEnd = lastDayOf(hints.month);
    const fy = fyStartOfMonth(hints.month);
    const years = [fy - 1, fy];
    const ends = hints.quarter !== null ? years.map((y) => quarterEndOf(y, hints.quarter!)) : years.flatMap((y) => [1, 2, 3, 4].map((q) => quarterEndOf(y, q)));
    const end = latestOnOrBefore(ends, monthEnd);
    if (!end) return null;
    return hints.quarter !== null ? { end } : { end, note: 'The quarter was taken from the month folder; check it.' };
  }
  if (hints.quarter !== null && hints.fyStart !== null) return { end: quarterEndOf(hints.fyStart, hints.quarter) };
  return null;
}

function halfEndFor(hints: EvidencePeriodHints): { end: string; note?: string } | null {
  if (hints.half !== null && hints.fyStart !== null && (hints.fyFromName || !hints.month)) return { end: halfEndOf(hints.fyStart, hints.half) };
  if (hints.month) {
    const fy = fyStartOfMonth(hints.month);
    const years = [fy - 1, fy];
    const ends = hints.half !== null ? years.map((y) => halfEndOf(y, hints.half!)) : years.flatMap((y) => [halfEndOf(y, 1), halfEndOf(y, 2)]);
    const end = latestOnOrBefore(ends, lastDayOf(hints.month));
    if (!end) return null;
    return hints.half !== null ? { end } : { end, note: 'The half-year was taken from the month folder; check it.' };
  }
  if (hints.half !== null && hints.fyStart !== null) return { end: halfEndOf(hints.fyStart, hints.half) };
  return null;
}

const firstDayOfPeriod = (end: string, months: number) => `${addMonths(end.slice(0, 7), 1 - months)}-01`;

/** The obligation and period key of a file, by the obligation's period shape. */
function periodFor(
  obligationId: string,
  shape: PeriodShape,
  hints: EvidencePeriodHints,
  catalogue: readonly CatalogueEntry[],
  refOverride?: string,
): PeriodResult | null {
  switch (shape) {
    case 'month': {
      if (!hints.month) return null;
      return { key: monthlyPeriodKey(obligationId, hints.month), start: `${hints.month}-01`, end: lastDayOf(hints.month) };
    }
    case 'quarter': {
      const q = quarterEndFor(hints, false);
      return q ? { key: periodEndKey(obligationId, q.end), start: firstDayOfPeriod(q.end, 3), end: q.end, note: q.note } : null;
    }
    case 'half': {
      const h = halfEndFor(hints);
      return h ? { key: periodEndKey(obligationId, h.end), start: firstDayOfPeriod(h.end, 6), end: h.end, note: h.note } : null;
    }
    case 'fy-end': {
      if (hints.fyStart === null) return null;
      const end = `${hints.fyStart + 1}-03-31`;
      return {
        key: periodEndKey(obligationId, end),
        start: `${hints.fyStart}-04-01`,
        end,
        note: hints.fyFromName ? undefined : 'The year was taken from the year folder; a yearly return is often filed in the next year. Check it.',
      };
    }
    case 'due-fy': {
      // A filing with no period is keyed by the financial year its due date falls in.
      const rule = catalogue.find((o) => o.id === obligationId)?.dueRule;
      if (rule?.kind === 'fixed-calendar-date') {
        const ref = refOverride ?? (hints.month ? lastDayOf(hints.month) : hints.fyStart !== null ? `${hints.fyStart}-04-01` : null);
        if (!ref) return null;
        const due = nextOccurrence(rule.month, rule.day, ref);
        return { key: fyPeriodKey(obligationId, fyKeyOf(fyStartOfMonth(due.slice(0, 7)))), start: null, end: null };
      }
      if (hints.fyStart === null) return null;
      return { key: fyPeriodKey(obligationId, fyKeyOf(hints.fyStart)), start: null, end: null };
    }
  }
}

/** Narrows the advance tax and MSME-1 families to one catalogue obligation and its period. */
function familyPeriod(
  family: 'advance-tax' | 'msme-1',
  hints: EvidencePeriodHints,
  catalogue: readonly CatalogueEntry[],
): { obligationId: string; period: PeriodResult | null } | null {
  if (family === 'advance-tax') {
    // Advance tax is paid inside its quarter (15 June, September, December and March).
    const q = quarterEndFor(hints, true);
    if (!q) return null;
    const quarter = quarterOfMonth(q.end.slice(0, 7));
    const obligationId = `it-advance-tax-q${quarter}`;
    return { obligationId, period: periodFor(obligationId, 'due-fy', hints, catalogue, firstDayOfPeriod(q.end, 3)) };
  }
  // MSME-1: April to September is due on 31 October, October to March on 30 April.
  const h = halfEndFor(hints);
  if (!h) return null;
  const obligationId = h.end.slice(5) === '09-30' ? 'mca-msme-1-apr' : 'mca-msme-1-oct';
  const period = periodFor(obligationId, 'due-fy', hints, catalogue, h.end);
  return { obligationId, period: period ? { ...period, note: h.note } : null };
}

/** Sheets the labour registers can read as a paysheet (`src/lib/labour-registers/parse.ts`). */
const REGISTER_SHEET = /\.(xlsx|xlsm|csv)$/i;

/**
 * The copies a file gets outside the filing calendar (the payroll import): NPS proofs also go to
 * the vault, PF and PT workings go to the vault, a paysheet sheet goes to its month's labour
 * registers (any other paysheet file to the vault), and insurance goes to the vault.
 */
export function evidenceRoutesOf(rule: EvidenceFamilyRule | null, kind: EvidenceKind, name: string, month: string | null): EvidenceRoute[] {
  const route = rule?.route;
  if (!route) return [];
  if ('vault' in route) return [{ to: 'vault', category: route.vault }];
  if ('workingsToVault' in route) return kind === 'working' ? [{ to: 'vault', category: route.workingsToVault }] : [];
  return REGISTER_SHEET.test(name.trim()) ? [{ to: 'registers', month }] : [{ to: 'vault', category: route.otherToVault }];
}

/** True when the rules let a file with no date in its folders or name be listed (insurance). */
export function evidenceUndatedAllowed(path: string): boolean {
  const route = familyRuleFor(path)?.route;
  return Boolean(route && 'vault' in route && route.undated);
}

/** Classifies one file; see the module comment for the rules. */
export function classifyEvidence(input: ClassifyEvidenceInput, options: ClassifyEvidenceOptions): EvidenceClassification {
  const catalogue = options.catalogue ?? COMPLIANCE_OBLIGATIONS;
  const trackFrom = trackFromMonthOf(options.trackFrom);
  const path = input.name && !input.path.endsWith(input.name) ? `${input.path}/${input.name}` : input.path;
  const kind = evidenceKindOf(path);
  const hints = periodHints(path);
  const rule = familyRuleFor(path);
  const notes: string[] = [];
  const fileName = path.split('/').pop() ?? '';
  const routes = evidenceRoutesOf(rule, kind, fileName, hints.month);
  const base: EvidenceClassification = {
    family: rule?.id ?? null,
    obligationId: null,
    periodKey: null,
    periodStart: null,
    periodEnd: null,
    kind,
    copy: kind !== 'working',
    beforeTrackFrom: false,
    notes,
    ...(routes.length ? { routes } : {}),
  };
  if (kind === 'working' && !routes.length) notes.push('A working: it is listed for the review and not copied into the app.');
  if (!rule) {
    notes.push('No rule says which filing this file is for. Add a rule to the evidence folder map.');
    return base;
  }
  if (rule.note) notes.push(rule.note);
  if (!rule.target) return base;

  let obligationId: string;
  let period: PeriodResult | null;
  if ('family' in rule.target) {
    const narrowed = familyPeriod(rule.target.family, hints, catalogue);
    if (!narrowed) {
      notes.push('No period found in the folder or file name.');
      return base;
    }
    obligationId = narrowed.obligationId;
    period = narrowed.period;
  } else {
    obligationId = rule.target.obligationId;
    const shape = periodShapeFor(obligationId, catalogue);
    if (!shape) {
      notes.push(`The obligation ${obligationId} is not in the catalogue yet.`);
      return { ...base, obligationId };
    }
    period = periodFor(obligationId, shape, hints, catalogue);
  }

  if (!period) {
    notes.push('No period found in the folder or file name.');
    return { ...base, obligationId };
  }
  if (period.note) notes.push(period.note);
  if (hints.monthSource === 'file_name') notes.push('The month was read from the file name; check it.');
  // The calendar keeps a monthly filing from the track-from month on. Any other filing is kept by
  // its due date (plan M1), which only the calendar row knows, so the apply step decides those.
  const monthly = period.key.includes('|m|');
  const beforeTrackFrom = monthly && period.start !== null && period.start.slice(0, 7) < trackFrom;
  if (beforeTrackFrom) notes.push('The month is before the track-from month, so the calendar has no row for it.');
  return { ...base, obligationId, periodKey: period.key, periodStart: period.start, periodEnd: period.end, beforeTrackFrom };
}
