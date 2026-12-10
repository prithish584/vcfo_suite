/**
 * MIS — the look of the PDF and Excel reports (owner, 2 Dec 2026: "for the PDF and the excel sheet
 * follow the design which is somewhat similar to the reference image"). The app itself follows the
 * VCFO design system; the two files follow the seniors' reference: navy section bands with an SBC
 * orange accent, white cards on a pale blue page, and the chart colours in the reference's order
 * (green, blue, purple, pink, then amber and lime). Hex without the hash for Excel; `#` for the PDF.
 */

import { bare, COLOR, REPORT_SERIES_HEX, SBC_SERIES_HEX } from '@/lib/doc-kit/tokens';

/** The report's colours, derived from the document kit tokens (the single source), without the `#`. */
export const REPORT = {
  navy: bare(COLOR.navy),
  navyMid: bare(COLOR.navyMid),
  orange: bare(COLOR.orange),
  orangeSoft: bare(COLOR.orangeSoft),
  ink: bare(COLOR.ink),
  muted: bare(COLOR.muted),
  line: bare(COLOR.line),
  page: bare(COLOR.page),
  card: bare(COLOR.card),
  rowAlt: bare(COLOR.rowAlt),
  positive: bare(COLOR.positive),
  danger: bare(COLOR.danger),
  info: bare(COLOR.info),
} as const;

/** The chart series colours, in the reference's order. */
export const REPORT_SERIES: readonly string[] = REPORT_SERIES_HEX.map(bare);

export const hexOf = (c: string) => `#${c}`;

/**
 * The branded trial palette (dashboardStyle 'sbc', owner, 3 Dec 2026: the demo books): SBC navy and
 * orange first, then blue, teal, gold and plum. Every colour is dark enough for a white ring label.
 */
export const SBC_SERIES: readonly string[] = SBC_SERIES_HEX.map(bare);

/** A chart item's colour: its `tone` slot, else its position. */
export const seriesColour = (tone: number) => REPORT_SERIES[tone % REPORT_SERIES.length];
