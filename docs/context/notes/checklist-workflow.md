# Checklist, gating, visibility and the step catalog

Gotchas already paid for once. Append when something costs more than a minute to figure out.

## Sequential checklist gate

- Steps unlock only after the previous **active catalog** item is terminal-complete
  (`completed` / `not-applicable` / client submit / deliver). Save-draft does not unlock.
  A lead's **Request manager approval / Submit** (`lead_manager_request` + `reviewing`)
  does not either: the step reads `waiting` (“Waiting on your manager…” for the lead,
  “Waiting on your approval…” for staff) until the manager accepts. Green tick = accepted.
- Rejected or unlocked-for-correction steps re-lock everything after them.
- Helper: `src/lib/checklist/checklist-step-gate.ts`. Server save path: `patchChecklistItem`.
- Copy: “This opens after {title} is complete.” / “Waiting on the client…” — never “access denied”.
- Overdue badges only on the current (active/waiting) step, never on locked future steps.
- Staff saves on a locked step (2026-11-12): `patchChecklistItem` refuses a staff patch that
  moves the step forward (`staffStatusLockMessage`: status to in progress / awaiting client /
  overdue / completed, a new `reviewing` or `accepted`, a delivery or completion stamp) with
  `ChecklistStepLockedError`; routes answer 409 with the lock message. Answers, notes and
  assignments still save, so a lead can prepare ahead. Allowed: back to not started, not
  applicable, reject, and reopening a step that already reads complete. The UI mirror is
  `useStepLockMessage` (Request manager approval, Accept, the lead's Submit).
- A client reminder about a locked step is refused (`resolveReminderTarget` → `step_locked`,
  409 from the remind route). Work lists never offer Remind there: `classifyStepKind` drops
  locked steps.
- Client **Progress** nav (`/app/client/progress`) was removed; the gated catalog
  now lives as a Create-project-style flowchart on Incorporation. Old `/progress`
  URLs redirect there. Staff progress CC is unrelated to intern overview.

## Step visibility (who reads what)

- Policy is pure in `src/lib/checklist/checklist-visibility.ts` and applied **server-side** in
  every route that returns `checklist_state` (`checklistStateForViewer(ctx, state)` in
  the engagements repository, incl. `/api/checklist-index`). Do not add a route that
  returns the raw blob. Viewers: `lead` (intern, full) · `firm` (admin / manager /
  super_admin) · `client`.
- **Lead → firm** (`isStepReleasedToFirm`): a plain save is the lead's private draft —
  the manager sees no answers, no uploads, no tick — until Request approval / Submit,
  Deliver to client, a client submission, an accept, or completed / N/A.
  A pending `clientFillRequest` alone does not release (the manager still sees the
  request itself and can decide it from the step page).
- **Firm → client** (`isStepReleasedToClient`): a `lead_manager_request` is the client's
  only once `reviewStatus === 'accepted'`. Under review, rejected, or after the client's
  own change request it is redacted to `{ status, approval, clientFillRequest, … }` —
  review trail, lock and `clientSubmittedAt` stripped, a lingering `completed` becomes
  `in-progress` — so the gate reads it as not done. `change_requested` is not a release;
  `pending_client` / `client_approved` are. Redaction is idempotent (test-covered).
- Files follow the owning step: `listDocuments` / `getDocumentById` drop index rows on
  unreleased steps (`checklist_state -> step_id` in SQL, not the whole blob), and
  `/api/milestone-documents/signed-url` 403s by matching a path segment to a field.
- `patchChecklistItem` merges onto the **persisted** row only. The browser's `current`
  copy is accepted and ignored — it is redacted for that role and writing it back would
  wipe another party's data. `patchChecklistItemInDb` no longer sends it.
- Step page: manager on an unreleased step gets the `ClientStepFieldPreview` card with
  the "Your project lead is still preparing this step…" intro plus the review panel;
  client gets the same card until accepted, with only the approval status line
  ("Change requested") and no Approve / Request-a-change buttons.
- Still bypasses the manager on purpose: the incorporation-drafts **share** (pre-7 →
  client downloads) and board-resolution **finalize / Send to client** (pre-2).
  Everything else a lead fills reaches the client only through Accept.

## Company type: Dependent vs Independent

- `engagements.ownership_type` (`subsidiary` default | `independent`), migration 0018.
  Domain `OwnershipType` in `src/data/engagements.ts`; API `ownershipTypeSchema`.
- Create project: **Company type** is the first control in Entity details, above
  “Where should work start?”. Independent hides Parent company details, Subsidiary
  details (any stage) and the Parent entity origin picker (origin forced `domestic`,
  so FEMA/TP calendar rows never apply). `createProjectBodySchema` requires parent
  fields only for `subsidiary`; PATCH accepts `null` to clear them.
- Checklist for independent: pre-1 loses the parent-entity sections (Foreign Entity,
  Foreign Entity Proof, Authorized Signatory, Signatory KYC) and `boardResolutionDate`
  — `fieldsForOwnership` / `isParentEntityField` in `checklist-responses.ts`, applied
  in the form hook (`allFields`), `ClientStepFieldPreview`, rail attachments, and
  `validatePre1Responses(…, { independent })`. pre-2 / pre-3 (parent board
  resolution) are seeded `not-applicable` at creation (`PARENT_ENTITY_ONLY_STEP_IDS`).
- Gate: an N/A step reads `done` wherever it sits (was `locked` until the sequence
  reached it); `deriveChecklistDisplayStatus` returns `not-applicable` for every bucket.
- Editing an existing project to Independent clears parent fields but does not
  retro-mark pre-2/3 N/A — do that by hand if it matters.

## Part A (pre-1), NIC code, manager windows, lead compliance gate (CR 2026-09-15)

- **Part A sections** live in one helper: `src/lib/checklist/part-a-sections.ts` — `PART_A_SECTION_ORDER`
  (MCA order), `partAsectionsFor(ownershipType)`, `partAFieldsFor(fields, ownershipType)`,
  `isParentEntityField`. `fieldsForOwnership` in `checklist-responses.ts` delegates to it for
  pre-1 only. The form hook, client preview, rail attachments and completeness all read the
  returned field list; `validatePre1Responses(responses, { visibleFieldIds })` requires only
  what is rendered. Never hard-code a tab list or count.
- Parent entity (name / reg no. / address / trademark / proof) is captured in Part A only
  (Dependent). The create/edit project form no longer asks it; `createProjectBodySchema`
  treats `parentEntityName/Address` as optional seeds. Generators still read
  `resolveParentEntity*` (Part A first, engagement row fallback).
- **NIC**: `nicCode` (5 digits, required, `PRE1_BASE_REQUIRED_TEXT_IDS`), `nicBusinessType`
  auto-filled in `setField` from `src/lib/incorporation/nic-2008.ts` (1,302 sub-classes, official MSME PDF
  parse — `src/data/nic-2008.json` is `[code, subclass, class]`). Unknown code = warning, not
  error. `nicBusinessType` renders read-only (like pre-5 expiry) and is stored in responses.
- **Windows**: `src/lib/projects/schedule-windows.ts` (`windowForStep`, `applyScheduleWindow`,
  `formatWindow`, `canSetScheduleWindows`). Repo `src/db/repositories/schedule.ts`
  (`setEngagementWindow`, `setComplianceInstanceWindow`; manager/admin/super only, throws
  otherwise). Routes `POST /api/engagements/:id/schedule`, `POST /api/filings/:id/window`.
  `engagements.schedule` jsonb (own column — `normalizeEngagementChecklistState` would treat a
  `schedule` key as a step) + `compliance_instances.window_*` (migration 0019; outside the
  regeneration upsert SET clause). UI: `ScheduleWindowControl` (writers) /
  `ScheduleWindowMeta` (readers); incorporation window on staff project page, step windows on
  non-Part-A/B staff step pages, compliance windows in the Filings register Window column.
  Today filings join DB windows by `${engagementId}:${obligationId}:${dueDate}:${periodLabel}`
  (= the client-side filing id). After a save, invalidate `['engagements']` / `['filings']`.
  SLA "Typically takes N working days" (client next-action) is gone; the window shows instead.
- **Lead compliance gate**: `isIncorporated` now also true when `stage !== 'Pre-Incorporation'`.
  `complianceEngagementsForRole('intern', …)` filters to incorporated engagements — used by the
  sidebar (Compliances group hidden when empty), `useInternPortfolio` (filings on Today), and
  `CompliancePages` (redirect to `/app/lead/today` when the lead has none). Other roles untouched.
- Cross-tenant repository tests for the schedule accessor remain in the deferred bucket
  (DB-backed tests are run manually — see STATE.md).

## SPICe+ Part B restructure (2026-09-16)

- Repeating lists (`type: 'repeat'`) live inside the step's flat `responses`, not a new column: `responses[groupId]` is the comma-joined ordered entry-id list and each answer is `responses["group.entryId.field"]`. Entry ids are `e` + 8 hex. Removing an entry writes `''` to its keys (the patch merge keeps unknown keys, so a delete must be an explicit blank). Never key anything by entry index — ids survive reorders and removals.
- `showWhen` / `labelWhen` inside an entry template name the *sibling* relative id; `expandRepeatEntry` re-points them to the concrete dotted id. Call `applyShowWhen` then `resolveFieldLabels` on the expanded fields wherever they render (editor, read-only record, repeat cards, attachments).
- Repeat-group errors: min/max on the group id, per-field on the dotted id. Section completion treats a group as pending when any error key equals the group id or starts with `${groupId}.`.
- `pre-6` Director KYC stays in the `checklist` array (labels, vault, old responses) but is in no phase — same pattern as `reg-2`. Do not delete it; `readProposedDirectors` needs it to rebuild pre-restructure engagements.
- Generators still consume the legacy `pre1` / `pre6` shapes. Do not pass raw step responses to them — go through `directorResponsesFromState(state)`, which overlays `pre-15` entries (as `director{n}*` and `residentDirector*` / `nrDirector*` slots) and `pre-14` registered office. `directorsAccepted` in `incorporation-docs-errors.ts` is the acceptance gate (pre-15 accepted with entries, else legacy pre-6 accepted).
- `pre-14` seeds once from `engagement.subsidiaryRegisteredAddress` (else legacy pre-6 / pre-8) via `updateItem(..., { clientResponsesOnly: true })`, gated on the form being open (`contentReady`) so a partial checklist load cannot wipe a saved address.
- `pre-16` submits validly with zero subscribers — "No subscribers to add" is a real terminal path, not a missing-field state. `minEntries: 0` + `emptyLabel`.
- Pre-8 file labels carry MCA form numbers (INC-33 MOA, INC-34 AOA, INC-35 AGILE-PRO-S) but the field ids did not change; stored uploads and `PRE8_REQUIRED_FILE_IDS` keep resolving.

## Pre-incorporation direct flow (2026-10-13)

Spec `docs/specs/pre-inc-direct-flow/` (CONTEXT, AUDIT, REPORT).

- **One policy module:** `src/lib/incorporation/pre-inc-direct-flow.ts`. `DIRECT_FLOW_STEP_IDS` = every
  active pre-incorporation step except `pre-2`. Lead-only fields: `pre-1` `nicCode`,
  `nicBusinessType`, `additionalNicCodes` (and its dotted entry ids). Never write a step id
  list for this rule anywhere else.
- **Who edits:** client and project lead fill the same tabbed form and either submits;
  manager / admin read and may "Reopen step". `filledBy: 'intern'` no longer hides a field on
  a direct-flow step — lead-only fields show the client a read-only row "Your project lead
  fills this." The server strips lead-only keys from client patches and submits.
- **Submit** (`POST …/checklist/submit`, `submitDirectFlowStep`): merge → shared validator
  (`src/lib/checklist/checklist-step-validation.ts`, the same function the form runs) → 422
  `fieldErrors` for a field the caller can fix → client with only lead-only gaps gets
  `waitingOnLeadPatch` (gate `waiting` for the client, `active` for the lead) → otherwise
  `directSubmitPatch` (`completed`, `reviewStatus: 'accepted'`, `clientSubmittedAt`,
  `deliveredToClientAt`, `submittedByName/Role`). `pre-12` copies the incorporation date here.
- **Reopen:** the unlock route and the client's "Request a change" write `directReopenPatch`
  (clears the submit stamps, no per-field unlock list — those cannot name repeat entry ids).
- **Read-time rules for old data** live in `isDirectFlowStepComplete`: accepted / completed /
  pending lead request / pending client submit read complete; rejected or reopened fields read
  open; `approval` and `clientFillRequest` are ignored. `isChecklistStepSequentiallyComplete`
  takes an optional `itemId` — pass it, or direct-flow steps read with the old rules.
- **Visibility:** direct-flow steps are released to the firm and the client at all times;
  `notes` is still stripped for the client. `pre-2` keeps the old rules.
- **Gate:** client may open a later direct-flow step read-only ("This opens after … is
  complete."); the server keeps `sequentialLockMessage`. Client writes to a submitted or
  waiting step get 409.
- **No approvals on direct-flow steps:** `RequestManagerApproval`, `ChecklistReviewActions`,
  `RequestClientFill`, `ClientStepApproveButton` render nothing there; `reviewChecklistItem`,
  `requestClientFill`, `decideClientFillRequest`, `clientApproveStep` throw
  `step_has_no_approval`. Every "pending manager decision" reader goes through
  `isAwaitingManagerDecision(itemId, slice)`.
- **Board resolution (`pre-2`) is the one approval:** lead "Send for manager approval"
  (submit route, lead + `pre-2` → `requestBoardResolutionApproval`: draft file must exist and
  the generation checks must pass) → manager "Approve and send to client"
  (`approveBoardResolution` = finalize + close `pre-2`; the finalize route is manager / admin /
  super admin only and 409s when not pending; Approvals inbox Accept on `pre-2` calls the
  same function) or "Send back" (note required, lead only hears it). While pending,
  `saveBoardResolutionDraft` and the generate route refuse the lead. Manager UI:
  `ManagerBoardResolutionReview` on the `pre-2` panel.
- **Slice keys added** (all three edits in `checklist-state-key.ts`): `submittedByName`,
  `submittedByRole`, `waitingOnLeadAt`, `waitingOnLeadByName`, `lastEditedAt`,
  `lastEditedByName`, `lastEditedByRole`. "Last edited by …" shows under the step title.

## Part A owner list (2026-11-02)

- The owner's handwritten list replaced the Part A (`pre-1`) questions. Client sections, in order:
  Business Description · Proposed Company Names (1 and 2) · Foreign Entity Details (name,
  address, country, state of incorporation, COI upload) · Proposed Directors · Proposed Share
  Capital Structure · Person Signing the Board Resolution (name, designation, KYC upload). The
  project lead's tab is **NIC Codes** (main and additional), last.
- Dropped from the form (stored values stay, nothing reads them as required): registration
  number, trademark, company mail and mobile, signatory gender, driving licence, utility bill,
  board resolution date. The signatory KYC upload reuses the `passportUrl` key.
- **Lead-only fields are hidden from the client** (`filterFieldsByViewer(…, 'client', itemId)`
  drops `isLeadOnlyField`) instead of showing "Your project lead fills this". Client portal
  sub-steps and the home popup drop them too.
- **Directors are back on Part A** in the legacy `directorCount` + `director{n}*` slots (2 to 4),
  so the board resolution (drafted at `pre-2`, before `pre-15`) can name them. Slots 3 and 4 use
  `showWhen.anyOf` (new; evaluate it with `showWhenMatches`). `pre-15` still wins once it has
  entries, and it seeds itself from Part A on first open (`seedProposedDirectorsFromPartA`, in
  the milestone autosave hook). Board-resolution missing-director links now point at Part A.
- The board resolution no longer requires a date; it prints today's date and the lead edits it.
- Section names live in `PART_A_SECTION`; the doc pack, assist profile and BR error links read it.
- **Part A is the client's; the lead fills only the NIC codes** (owner, 2026-11-02, second pass).
  `isClientOnlyField` (pre-inc-direct-flow) marks every `pre-1` field except the lead-only NIC
  fields and `stepRemarks`. `canRoleEditField('intern', …)` is false for them, the lead's saves
  are stripped with `stripClientOnlyResponses` (form, PATCH route, submit), and the lead's form
  renders them as a read-only record. A lead's Submit while client answers are missing gets
  "Waiting on the client" (form) or a 422 (server), never `waiting_on_lead`.
- Part A defaults (share capital, two directors) apply to the client's draft only; staff read
  what was saved (`use-milestone-draft.ts`). "Ask client" is not offered on lead-only fields.
- **Client portal step 1 is the lead's page**: the same tabbed `MilestoneResponseForm` (variant client,
  `sectionTabs`) as a card on its own (no "What this step captures" card, sub-steps or views), with "Request a change" under it once done.
- **Every client step page uses the lead's layout** (owner, 2026-11-02): the shared form card on
  its own, read-only where the client does not fill; file requests, approval, "Message the lead",
  "Request a change" and "Go to step n" sit under it. Steps with no client-visible answer fields,
  and client-owned steps outside the direct flow (edited as rows, since the shared form is
  read-only for the client there), keep a plain answers card titled with the step — the
  "What this step captures" status block, sub-steps and description are gone everywhere.

## Owner fixes 2026-11-05

- Proposed names must end with "Private Limited" ("India" is not required); the error reads
  `Name must end with "Private Limited".`
- `boardResolutionDate` is back on Part A, in "Person Signing the Board Resolution", required and
  client-owned (the lead reads it). `collectBoardResolutionMissingFieldRefs` requires it again.
- The client's Submit raises a "Details submitted" pop-up (`showClientSubmittedNotice`,
  `ClientSubmittedNotice` mounted in `ClientPortalShell`) that survives the move to the next step.
- The board resolution preview on the manager's review and the client's board page sits in
  `FitToWidth`, which scales the ~800px Word page into its column so it never runs under the rail.
- The staff sidebar now starts as the rail (opens on hover) when nothing is saved; the pin
  button or "[" still pins it.

## GST registration back to the plain step (2026-11-11)

- Owner decision: every GST REG-01 screen built from the portal screenshots is removed. That is
  the 9 November tabbed form (commit 85bfab66 and its follow-up f4b28591, undone in the working
  tree) and the portal look, autofill and embedded form built on 11 November (never committed).
  `reg-4` is a normal registration step again: GSTIN, registration date, certificate and the
  LUT fields, filled by the project lead. It is no longer a direct-flow or parallel step.
  A new design for the left side of the GST page follows.
- Explanations on the registration record now open from an "i" at the right end of the card
  head (`src/components/ui/info-button.tsx`): the About card keeps only the SOP link, the
  Applies because / Not needed card is one line. Staff page `RegistrationView` and
  `AppliesCard`; client page `TextCard` with `info`.

## GST registration tracker (2026-11-11)

- The GST registration record (`reg-4`, staff `RegistrationView` and client `RegistrationPage`)
  replaces the generic Steps card and the "Filled by SBC" card with
  `src/components/compliances/GstRegistrationTracker.tsx`. Rules and dates are pure in
  `src/lib/registrations/gst-tracker.ts`.
- **Firm policy SBC-STD-AI-02 governs this page** ("Agents prepare. Humans file."). The authorised
  signatory files on the GST portal in their own session with their own DSC or EVC. The tool
  only records what a person read on the portal. It asks for no portal password, OTP or EVC,
  never signs in to or reads the portal, and the VCFO Assist card is hidden on GST because
  statutory portals are on the policy's browser block-list. Machine access, if ever wanted,
  goes only through a contracted GST Suvidha Provider with the taxpayer's API consent.
- **Date (top right of the record head, `GstScheduleDates`).** One date: the day the registration
  is scheduled on the firm calendar (start of the step's schedule window). The application and
  the LUT are filed that day; the LUT is the next step to build. With no window, the statutory
  deadline (incorporation + 2 weeks) is shown, labelled "Not yet scheduled on the firm calendar".
- **Stages.** 1 Application filed (filed on, ARN, ARN date) · 2 Aadhaar authentication (tick box:
  `done` / `pending` = yet to be done) · 3 SRN · 4 Outcome: Approved (GSTIN, date of registration,
  jurisdiction, certificate) or Resubmission (reason for rejection, revised date).
- **Storage.** Milestones are the registration's SBC fields (`compliance_subject_fields`, side
  `sbc`, key `reg-4`; keys in `src/data/compliance-inputs.ts`), not checklist answers, because the
  checklist hides a lead's draft from the manager and the client. Staff write, the client reads.
  Values may be 2,000 characters (rejection notices). On approval the tracker also writes
  `gstinNumber` and `gstRegistrationDate` to the `reg-4` checklist responses, which start the GST
  return calendar. The certificate uploads to `gstCertificateUrl` on the step.
- **Reminder.** `src/jobs/gst-registration-start.ts`, daily 08:30 IST: on a calendar-scheduled day
  with no ARN, the lead and the manager get an email and a bell notification (`compliance.reminder`).
  Staff only; never a client, never a portal. System read: `systemGstDueToday`.

## LUT tracker (2026-11-11)

- The LUT record (`reg-5`, Form GST RFD-11) replaces the generic Steps card and the "Filled by SBC"
  card with `src/components/compliances/LutRegistrationTracker.tsx`; rules in
  `src/lib/registrations/lut-tracker.ts`. It reuses the GST tracker's exported building blocks.
- Same policy as GST (SBC-STD-AI-02): the authorised signatory files on the GST portal in their own
  session; the tool records what they read. No GST login, password, OTP or EVC field, and nothing
  signs in to or reads the portal. The owner asked for credential-based fetching from the portal on
  2026-11-11; it was declined under policy rules 1 and 2.
- Date in the record head (`LutScheduleDate`): the GST registration day from the firm calendar.
- Stages: 1 Application filed (GST login created on, LUT application filed on; financial year
  derived) · 2 LUT allotted (date allotted by the GST portal, LUT number). Validity = 31 March of the
  financial year.
- Storage: SBC fields on `reg-5` (`gst-login-on`, `filed-on`, `fy`, `allotted-on`, `arn`). The filing
  date and number are mirrored to `lutFilingDate` / `lutArn` on the checklist step, which the
  registration facts and the credentials workbook already read.

## Who records the GST and LUT trackers (2026-11-12)

- Owner rule: the project lead and the client fill the trackers; the manager, the admin and the
  super admin see what has happened and do not record it. The rule is
  `canRecordRegistrationTracker` in `src/lib/registrations/tracker-access.ts` and the repository
  enforces it: `saveSubjectFields` refuses SBC-side writes on `reg-4` and `reg-5` from any other
  role before any query, and lets a client write them (without the submit stamp a client's own
  details get).
- The staff page shows the fields to a lead and a read-only record with the line "View only. The
  project lead or the client records each stage." to the manager and the admins. The client portal
  shows the fields; the notice keeps the client wording (`audience="client"`).
- The checklist copy (GSTIN and date of registration to `gstinNumber` / `gstRegistrationDate`,
  LUT filing date and number to `lutFilingDate` / `lutArn`) now runs in the repository after the
  save (`trackerChecklistMirror` plus `patchChecklistItem`), so a client's entry reaches the return
  calendar too. A failed copy is logged and does not fail the save. The REG-06 certificate upload
  stays with the lead; the client sees the download once it is on file.

## Registration tracker card and soft corners (2026-11-11)

- The GST and LUT records show their tracker as one compact card
  (`src/components/compliances/tracker-card.tsx`): closed, it shows the stage count, four key facts
  and the notice; opened, it shows the stages as the same tab strip the incorporation step forms use
  (`InternSectionHeadingNav`: green tick on a completed tab), the stage's fields, and Back / Next.
  It opens on the current stage. Closed by default.
- Registrations pages (staff `RegistrationsView` and `RegistrationView`, client `RegistrationsPage`
  and `RegistrationPage`) carry the `reg-soft` wrapper class, which raises the radius tokens to
  8-14px inside those pages only. The rest of the app keeps the 6px design tokens.

## Drafts on steps not open yet (PLAN K, 26 Nov 2026)

- The card rule (`checkResponseRow` in `src/lib/actions/checklist/rules.ts`) lets a step that is only
  `locked` (not open yet) take a draft save: the `gate` check is ok with the note "Saved as a draft: …
  opens after …". Still held: a finished step (`done`), a field another role owns (DR-04), and a
  `waiting` step unless the row goes to the manager. Submit order is unchanged: the save path never
  submits, and `submitDirectFlowStep` / the gate decide submits as before. The server save path
  (`patchChecklistItem`) only ever refused locked steps for clients, so nothing changed there; the lead
  already opens and edits every step (`internViewerAccess`).
- The data router still prefers an open step for a fact that several steps use, and a GST run still
  writes the registration's copy for a step not open yet (`copyInstead` in `data-router/plan.ts`).
- Fill into app never submits. Auto saves every step's rows as drafts in order; Manual walks every
  page and Accept is a Save. "Submit ready steps" (`submitReadySteps`, `POST /api/ask/fill/:runId/submit-ready`)
  submits complete steps in order and stops at the first that is not ready.
- Completeness marks: `src/lib/incorporation/step-completeness.ts` reads the step's own validator
  (`validateStepAgainstState`). The lead's step rail and the fill rail show `StepCompletenessMark`
  (the tab tick, or the tab's red square with "N to fill"). The rail marks only the open step and
  steps holding drafts, and never on a manager's rail (their copy of the state hides the lead's drafts).
- Stale copies, minimal version: a step filled before it opened is recorded as `early` on the run and
  on its `ask.fill.step` audit line ("filled … before it opened; please check it"). While the fill
  rail is open, a value it saved that another step now holds differently (`otherStepValue`) shows as
  "Check …". There is no field-level yellow mark on the step page yet.
