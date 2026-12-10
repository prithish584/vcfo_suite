import { COLOR, statusTone, toneColor } from '@/lib/doc-kit';

/**
 * RECEIVABLES EMAIL THEME — the colours of every receivables email table, taken from the SBC
 * Document Kit so the email, the PDF and the Excel are one palette. One module: the summary email,
 * the v2 emails and the collections email all import from here.
 */
export const EMAIL_COLOR = {
  /** The one SBC orange: table heads and the rule over a total. */
  orange: COLOR.orange,
  /** The pale orange of month titles and note bands. */
  band: COLOR.orangeSoft,
  /** Received rows. */
  paid: COLOR.positiveSoft,
  grid: COLOR.line,
  ink: COLOR.ink,
  muted: COLOR.muted,
  white: COLOR.white,
  /** Status colours, from the kit's status map (overdue, due today, received). */
  overdue: toneColor(statusTone('overdue')),
  dueToday: toneColor(statusTone('due-today')),
  received: toneColor(statusTone('received')),
} as const;
