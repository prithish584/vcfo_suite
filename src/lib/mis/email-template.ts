import { z } from 'zod';
import type { MisEmailFigure, MisEmailTemplate } from './model';

/**
 * MIS — what a sender may change in the monthly email before sending (owner, 10 Dec 2026: "anyone
 * can change what they want to send"). This file is pure, so the Send dialog and the server read the
 * same rules. The text is the sender's own. Figures can be shown or hidden and put in order, but
 * their amounts always come from the month's snapshot, so the email cannot disagree with the MIS.
 * A sender may save the choices as the client's template (`MisSettings.emailTemplate`); the decision
 * notes and the message belong to one month and are never saved.
 */

export const MIS_EMAIL_FIGURES: MisEmailFigure[] = ['revenue', 'ebitda', 'ebitdaPct', 'pat', 'cash'];

export const MIS_EMAIL_FIGURE_LABELS: Record<MisEmailFigure, string> = {
  revenue: 'Revenue',
  ebitda: 'EBITDA',
  ebitdaPct: 'EBITDA margin',
  pat: 'PAT',
  cash: 'Cash and bank',
};

/** The email shows one to this many tiles. */
export const MIS_EMAIL_MAX_FIGURES = 4;
/** A sender may pick at most this many decision notes. */
export const MIS_EMAIL_MAX_PICKED = 5;

/** The email as it is when nobody changed anything. */
export const DEFAULT_MIS_EMAIL: Required<MisEmailTemplate> = {
  greeting: '',
  signOff: '',
  figures: ['revenue', 'ebitda', 'pat'],
  showChange: true,
  showHeadline: true,
  showHealth: false,
};

/** One decision note the sender keeps: its place among the month's "needs decision" notes, and its wording for this email. */
export type MisEmailDecisionPick = { index: number; text?: string };

/** The choices for one send: the template plus the decision notes. Absent `decisions` = the first two. */
export type MisEmailEdits = MisEmailTemplate & { decisions?: MisEmailDecisionPick[] };

const figures = z
  .array(z.enum(MIS_EMAIL_FIGURES as [MisEmailFigure, ...MisEmailFigure[]]))
  .min(1)
  .max(MIS_EMAIL_MAX_FIGURES)
  .transform((list) => [...new Set(list)]);

/** How the preview and send routes read the sender's choices. */
export const misEmailEditsSchema = z.object({
  greeting: z.string().max(200).optional(),
  signOff: z.string().max(500).optional(),
  figures: figures.optional(),
  showChange: z.boolean().optional(),
  showHeadline: z.boolean().optional(),
  showHealth: z.boolean().optional(),
  decisions: z
    .array(z.object({ index: z.number().int().min(0).max(99), text: z.string().max(1000).optional() }))
    .max(MIS_EMAIL_MAX_PICKED)
    .optional(),
});

/** The saved template filled in with the defaults. */
export function resolveMisEmail(t: MisEmailTemplate | null | undefined): Required<MisEmailTemplate> {
  const figuresOk = t?.figures?.filter((f) => MIS_EMAIL_FIGURES.includes(f)).slice(0, MIS_EMAIL_MAX_FIGURES);
  return {
    greeting: t?.greeting ?? DEFAULT_MIS_EMAIL.greeting,
    signOff: t?.signOff ?? DEFAULT_MIS_EMAIL.signOff,
    figures: figuresOk?.length ? [...new Set(figuresOk)] : DEFAULT_MIS_EMAIL.figures,
    showChange: t?.showChange ?? DEFAULT_MIS_EMAIL.showChange,
    showHeadline: t?.showHeadline ?? DEFAULT_MIS_EMAIL.showHeadline,
    showHealth: t?.showHealth ?? DEFAULT_MIS_EMAIL.showHealth,
  };
}

/** The part of one send's choices that is saved for the client's next months (no notes, no message). */
export function templateOf(edits: MisEmailEdits): MisEmailTemplate {
  const r = resolveMisEmail(edits);
  return { greeting: r.greeting.trim(), signOff: r.signOff.trim(), figures: r.figures, showChange: r.showChange, showHeadline: r.showHeadline, showHealth: r.showHealth };
}

/** How many of the template's choices differ from the default email (the "3 changes" badge). */
export function misEmailChanges(t: MisEmailTemplate): number {
  const r = resolveMisEmail(t);
  const d = DEFAULT_MIS_EMAIL;
  return [
    r.greeting.trim() !== d.greeting,
    r.signOff.trim() !== d.signOff,
    r.figures.join() !== d.figures.join(),
    r.showChange !== d.showChange,
    r.showHeadline !== d.showHeadline,
    r.showHealth !== d.showHealth,
  ].filter(Boolean).length;
}
