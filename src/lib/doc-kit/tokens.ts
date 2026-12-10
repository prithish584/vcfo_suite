/**
 * SBC Document Kit — the one set of design tokens for every generated document (PDF, Excel, CSV,
 * and the colours of the receivables email table). Every hex carries the `#`; use `bare()` where a
 * format wants it without (Excel ARGB, the MIS brand file).
 *
 * The look follows the MIS profitability PDF the owner approved: navy bands, ONE SBC orange, white
 * cards on a pale blue page, Roboto. Nothing else in the app should hold its own copy of these.
 */

export const COLOR = {
  navy: '#14305E',
  navyMid: '#1E4384',
  /** The one SBC orange. */
  orange: '#EC6A1F',
  orangeSoft: '#FDEEDD',
  ink: '#0F1F3D',
  muted: '#5E6E85',
  line: '#DCE3ED',
  page: '#F3F6FB',
  card: '#FFFFFF',
  white: '#FFFFFF',
  rowAlt: '#F7F9FC',
  subtotal: '#F5F7FA',
  positive: '#15803D',
  warning: '#B26A00',
  danger: '#C0182F',
  info: '#2F6FEB',
  /** Soft backgrounds for status pills and Excel status cells. */
  positiveSoft: '#E6F4EA',
  warningSoft: '#FFF1D6',
  dangerSoft: '#FCE8EB',
  mutedSoft: '#EDF1F7',
  infoSoft: '#E8F0FE',
} as const;

export type ColorName = keyof typeof COLOR;

/** The chart series colours, in the reference's order (green, blue, purple, pink, amber, lime). */
export const REPORT_SERIES_HEX = ['#18A57F', '#2F6FEB', '#8B5CF6', '#E8457A', '#F29D12', '#6BA815'] as const;

/** The branded trial palette: SBC navy and orange first, then blue, teal, gold and plum. */
export const SBC_SERIES_HEX = ['#14305E', '#EC6A1F', '#2E86C1', '#17A589', '#B7950B', '#7D3C98'] as const;

/** A hex without its `#` (Excel wants `FF` + this as ARGB). */
export const bare = (hex: string): string => hex.replace(/^#/, '');

/** Roboto 400 / 500 / 700, the TTFs in `public/fonts`. */
export const FONT_FAMILY = 'Roboto';
export const FONT_FILES = [
  { file: 'Roboto-Regular.ttf', weight: 400 },
  { file: 'Roboto-Medium.ttf', weight: 500 },
  { file: 'Roboto-Bold.ttf', weight: 700 },
] as const;

/** The footer line printed on every document. */
export const PREPARED_WITH = 'Prepared with VCFO Suite by SBC';

/** Type sizes in points. `dense` is for dashboards only; lists, statements and briefs use `normal`. */
export const TYPE = {
  title: 18,
  subtitle: 10,
  band: 9,
  body: 8.5,
  bodyDense: 7,
  head: 8,
  headDense: 6.6,
  small: 7,
  footer: 5.6,
} as const;

/** A4 in points. */
export const A4 = { w: 595.28, h: 841.89 } as const;
