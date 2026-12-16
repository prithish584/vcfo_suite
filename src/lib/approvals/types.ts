/**
 * ONE APPROVAL INBOX — the shape of one thing waiting for a person (docs/specs/ask-vcfo/
 * MEMORY-AND-AGENTS-PLAN.md, Phase 4 item 4). Pure and client-safe: the repository
 * (`src/db/repositories/approvals-inbox.ts`), the control room card and the chat's `approvals`
 * block all read this one type.
 *
 * Kinds:
 *   changeset   — an Ask review card waiting for a decision (`ask_changesets`).
 *   step        — a checklist step waiting on a manager or admin (the Approvals page's rule,
 *                 `src/lib/projects/pending-approvals.ts`).
 *   before_fill — a "Before I fill" list the person saved to come back to. It lives only in this
 *                 browser's storage, so only the page adds it (`./before-fill.ts`).
 *   otp         — a "Your turn: type the OTP" request (`agent_otp_requests`).
 *   attestation — an Assist run whose form is filled and still needs the certifier's checks (G17).
 *   filing      — a statutory filing at a step of the approval chain this person may pass: manager
 *                 review, admin approval, client approval or the filing check (16 Dec 2026).
 */

export const APPROVAL_KINDS = ['changeset', 'step', 'before_fill', 'otp', 'attestation', 'filing'] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

/** The word a person reads for each kind. At most 32 characters, the block's limit. */
export const APPROVAL_KIND_LABEL: Readonly<Record<ApprovalKind, string>> = {
  changeset: 'Review card',
  step: 'Step approval',
  before_fill: 'Before I fill',
  otp: 'OTP',
  attestation: 'Certifier checks',
  filing: 'Filing approval',
};

/** Who may act on the item, in words, and whether the person reading the list is one of them. */
export interface ApprovalActor {
  label: string;
  you: boolean;
}

export interface ApprovalItem {
  /** `<kind>:<row id>`, unique across kinds. */
  id: string;
  kind: ApprovalKind;
  title: string;
  /** The client's company name, when the item belongs to one. */
  client: string | null;
  /** When it started waiting (ISO). */
  since: string;
  /** When it lapses (ISO): a card's or an OTP request's expiry. Null when nothing lapses. */
  due: string | null;
  /** Where the person acts. An in-app path (`/app/...`) only, never an outside address. */
  href: string | null;
  actor: ApprovalActor;
}
