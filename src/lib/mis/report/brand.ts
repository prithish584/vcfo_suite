/**
 * MIS — the look of the PDF and Excel reports (owner, 2 Dec 2026: "for the PDF and the excel sheet
 * follow the design which is somewhat similar to the reference image"). The app itself follows the
 * VCFO design system; the two files follow the seniors' reference: navy section bands with an SBC
 * orange accent, white cards on a pale blue page, and the chart colours in the reference's order
 * (green, blue, purple, pink, then amber and lime). Hex without the hash for Excel; `#` for the PDF.
 */

export const REPORT = {
  navy: '14305E',
  navyMid: '1E4384',
  orange: 'EC6A1F',
  orangeSoft: 'FDEEDD',
  ink: '0F1F3D',
  muted: '5E6E85',
  line: 'DCE3ED',
  page: 'F3F6FB',
  card: 'FFFFFF',
  rowAlt: 'F7F9FC',
  positive: '15803D',
  danger: 'C0182F',
  info: '2F6FEB',
} as const;

/** The chart series colours, in the reference's order. */
export const REPORT_SERIES = ['18A57F', '2F6FEB', '8B5CF6', 'E8457A', 'F29D12', '6BA815'] as const;

export const hexOf = (c: string) => `#${c}`;

/**
 * The branded trial palette (dashboardStyle 'sbc', owner, 3 Dec 2026: the demo books): SBC navy and
 * orange first, then blue, teal, gold and plum. Every colour is dark enough for a white ring label.
 */
export const SBC_SERIES = ['14305E', 'EC6A1F', '2E86C1', '17A589', 'B7950B', '7D3C98'] as const;

/** A chart item's colour: its `tone` slot, else its position. */
export const seriesColour = (tone: number) => REPORT_SERIES[tone % REPORT_SERIES.length];
