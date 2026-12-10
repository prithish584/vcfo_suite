/**
 * MIS — performance bands for the Client and Service line sections (owner, 10 Dec 2026). Each client
 * or service line is Good, Average or Bad by its own EBITDA margin, measured against the average
 * margin of its group this month. Nothing is fixed: the bands move with each book and each month.
 *
 * - Good: a margin at or above the group's average margin.
 * - Average: a margin from half the average up to the average.
 * - Bad: a margin below half the average, a loss, or cost with no revenue.
 *
 * When the group as a whole makes a loss, Good is any profit, Average is a loss smaller than the
 * group's, and Bad is the rest. Rows with no margin of their own ("Unallocated", "Others", other
 * overheads) have the band 'none' and are drawn in grey.
 *
 * The group average is the right yardstick, not the firm's EBITDA %: service line margins are
 * before the unallocated corporate overhead, and client margins leave out revenue the sales file
 * does not name, so each group is judged against itself. Pure; the dashboard, the PDF and the
 * Excel report all read the colours from here.
 */

export type Band = 'good' | 'average' | 'bad' | 'none';
export type RankedBand = Exclude<Band, 'none'>;

/** The thresholds for one section this month, as fractions (0.2427 = 24.27%). */
export type BandRule = {
  /** The group's average margin: the dashed line on the margin bars. */
  average: number;
  /** A margin at or above this is Good. */
  good: number;
  /** A margin at or above this (and below `good`) is Average; below it is Bad. */
  floor: number;
  /** What the average is taken over, for the rule line: "clients" or "service lines". */
  over: string;
};

export const BAND_ORDER: RankedBand[] = ['good', 'average', 'bad'];

export const BAND_LABELS: Record<Band, string> = {
  good: 'Good',
  average: 'Average',
  bad: 'Bad',
  none: 'No margin of its own',
};

/**
 * The band colours (owner, 10 Dec 2026): Good is the navy of the MIS section banners, Average the
 * orange of their icon block, Bad the report's red, and a row with no margin a light grey. Hex
 * without '#', as the Excel report writes colours; `bandHex` adds it for the screen and the PDF.
 */
export const BAND_COLOURS: Record<Band, string> = {
  good: '0B2A5B',
  average: 'F58220',
  bad: 'C0182F',
  none: 'B8BFCC',
};

/** The text colour that reads on each band's fill (a ring label inside its slice). */
export const BAND_TEXT: Record<Band, string> = {
  good: 'FFFFFF',
  average: 'FFFFFF',
  bad: 'FFFFFF',
  none: '1D2433',
};

export const bandHex = (band: Band): string => `#${BAND_COLOURS[band]}`;

/** The rule for a group whose revenue and EBITDA add up to these figures; null when the group has no revenue. */
export function bandRule(revenue: number, ebitda: number, over: string): BandRule | null {
  if (!(revenue > 0)) return null;
  const average = ebitda / revenue;
  return average > 0 ? { average, good: average, floor: average / 2, over } : { average, good: 0, floor: average, over };
}

/**
 * The band of one row. `revenue` and `ebitda` are the row's own figures; a row with cost but no
 * revenue is Bad, a row with neither has no band.
 */
export function bandOf(rule: BandRule, revenue: number | null | undefined, ebitda: number): RankedBand | 'none' {
  if (!revenue || revenue <= 0) return ebitda < -0.5 ? 'bad' : 'none';
  const margin = ebitda / revenue;
  if (margin >= rule.good) return 'good';
  if (margin >= rule.floor) return 'average';
  return 'bad';
}

/** A margin as the rule line prints it: "24.27%". */
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/**
 * The line under a banded chart that says how the bands were set this month, e.g. "Bands this
 * month: Good ≥ 24.27% (the average across clients) · Average 12.14–24.27% · Bad < 12.14% or a loss".
 */
export function bandRuleText(rule: BandRule): string {
  if (rule.average > 0)
    return `Bands this month: Good ≥ ${pct(rule.good)} (the average across ${rule.over}) · Average ${pct(rule.floor)}–${pct(rule.good)} · Bad < ${pct(rule.floor)} or a loss`;
  return `Bands this month: the ${rule.over} make a loss of ${pct(-rule.average)} on average · Good = any profit · Average = a loss below ${pct(-rule.average)} · Bad = a deeper loss`;
}

/** "Northwind, Contoso, Tailspin +4 more": the first names of a band, for the legend's second line. */
export function bandMembersLine(names: string[], show = 3): string {
  if (names.length <= show) return names.join(', ');
  return `${names.slice(0, show).join(', ')} +${names.length - show} more`;
}
