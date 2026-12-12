# Notifications bell and announcements

Gotchas already paid for once. Append when something costs more than a minute to figure out.

## Notifications live popup

- Inbox-only (the signed-in user’s **received** rows, not firm-wide, not sent
  email). New ids popup one-at-a-time; first visit seeds history so refresh
  does not replay. Storage `vcfo.notifications.popup.{userId}`.
- Poll: 4s **head** (`GET /api/notifications?head=1` → latestId / unread / count)
  then invalidate the inbox query only when that fingerprint changes. Same
  cadence as announcements; do not refetchInterval the full inbox on AppContext.
- Close (X / backdrop / Esc) genies into `[data-notifications-bell-target]`
  via shared `measureGenieDock`. Reduce-motion skips the flight. Landing
  pulses the bell. Auto-popup does **not** mark read. No Got it / parks copy.
- Every notification click opens the same card (`requestNotificationPopup` /
  `vcfo-notifications-show`) and marks the row read: bell rows received **and
  sent**, history page rows, client portal rows (12 Dec 2026). The client portal
  mounts `NotificationLivePopup` in `ClientPortalShell` with the portal theme
  (`data-theme` wrapper, because the card is portaled to `body`, outside `.cp`).
- The card shows title, message and a key–value list from
  `notificationDetailRows` (`src/lib/notifications/notification-detail.ts`):
  received → By, Client, Phase, Step, Status (from → to), Reason, Due, When;
  sent → To, Subject, Status, Reason, Client, Phase, Step, When. One primary
  action: Open step / Open / Download; Noted turns quiet beside it.
- Detail comes from `payload.detail` (`{ phase, step, from, to, reason,
  dueDate }`) in `notifications.description`. Old rows have none: phase and
  step are worked out from `itemId`, else the `/step/<slug>` in `href`. Sent
  rows store `recipients` (every address); old sent rows parse the body.
- BUG-06: an empty body reads as the title, never the raw JSON. Any JSON object
  in `description` is a payload.
- Links are resolved for the reader's role at display time
  (`resolveNotificationHrefForRole` in `notification-target.ts`, used by
  `notificationOpenHref`): a step opens the same step in the reader's pages, a
  shared page (`/app/manager/approvals` → `/app/admin/approvals`) swaps the
  role segment, anything else falls back to the reader's record of the client
  or home. `ROLE_PAGE_SECTIONS` is tested against the `app/app/<segment>`
  folders: add a page folder, add it there.
- The client portal has one bell (top bar). The sidebar's Updates group
  (Announcements, Notifications) is gone; both live behind the top bar.

## Notifications dismiss / history

- Bell is a **Popover** (click outside or Esc to close). Any row click marks
  read, closes the panel and opens the detail card. Unread is `.unread-edge`
  (left primary bar), not a dot.
- Clear (today / this week / all) **hides from the inbox** via
  `notifications.dismissed_at`. Rows are not deleted. Undo undismisses
  (`dismissed_at = null`). Legacy `action: 'delete'` maps to dismiss.
- **Today** = calendar date in `Asia/Kolkata`. **This week** = Monday 00:00 IST
  through Sunday 23:59 IST (includes today). Clear actions apply to the
  current Received/Sent tab.
- History: `/app/{intern|manager|admin|client|super}/notifications`,
  `GET /api/notifications?history=1`. Apply `0012_notification_dismissed_at`.
- Toast id `notification-undo` (top-right, 7s). Row exit animation 300ms.

## Announcements (not notifications)

- Announcements are firm-wide news (Finance Act, circulars, process notes). The
  bell is still per-user work alerts (`notifications`).
- Super Admin, Admin, and Project Manager can post. The author's name is stored
  on the row. Project leads and clients can read the same board; they cannot compose.
- Routes: `/app/{role}/announcements`. Navbar megaphone (unread via
  `vcfo.announcements.read.{userId}`) is the in-app list; client inbox still has a
  compact list. Kind + `author_role` on the row (migration 0010).
- Live popup: new posts (compose or RSS ingest) appear for every signed-in role
  within a few seconds. `useAnnouncements` keeps a 4s **head** poll
  (`GET /api/announcements?head=1`) and only refetches the full board when
  latest id / count changes. Do not put `refetchInterval` on the fat list —
  JSON.parse of announcement bodies on the main thread froze hover/clicks.
  The card genies into `[data-announcements-bell]` (~1s, Framer `m` + FLIP rects).
  Reduce-motion / appearance `motion === 'none'` skips the genie and just hides.
  Genie does
  **not** mark read. Already-shown ids live in `vcfo.announcements.popup.{userId}`.
  First visit seeds history and may queue today’s unseen (cap 3). Authors skip
  their own posts. Queue is one-at-a-time. Clicking a megaphone-dropdown row or
  Latest row always reopens the same card (`requestAnnouncementPopup` /
  `vcfo-announcements-show`) even if the id is already in the popup set; close
  still genies to the megaphone. Close the live card with X, backdrop, or Esc
  (no Got it button; no “parks on the megaphone” / queue footer copy). Row click
  still marks read.
- Official RSS/Atom: staff paste a **feed URL** (not a homepage) from an allowlisted
  host (`src/lib/notifications/announcements.ts` `OFFICIAL_FEED_HOSTS`). Inngest `announcement-feeds`
  runs once at 06:00 Asia/Kolkata while `WATCH_ENABLED` is off. With it on, Watch does this
  work instead (see "Official updates (Watch)" below). We never read login pages, and MCA and
  Income Tax India stay manual. Tracking junk (`utm_source=chatgpt.com`, gclid) is stripped from
  URLs.
- Portals catalog: `src/lib/notifications/announcement-portals.ts`, rendered on the Announcements
  page. LEI renewal uses `ccilindia-lei.co.in` (official LOU), not the ads agent at
  legalentityidentifier.in. The old once-per-IST-day dialog
  (`vcfo.announcements.daily.{userId}.{ymd}`) is only a skip-list on first popup
  init so those users are not replayed.
- Apply schema: `npm run db:migrate` (0009_announcements, 0010_announcement_kind).
- Megaphone dropdown filters All / Important / General. There is no `important`
  kind: Important = `deadline` + `compliance`; General = `general`; All = every
  kind. Unread uses a 3px left primary bar (`.unread-edge`) plus a name-dot;
  same bar replaces the notifications unread dot. Writer CTA goes to
  `/app/{role}/announcements?compose=1`. Storage is still
  `vcfo.announcements.read.{userId}`. Genie target: `[data-announcements-bell]`.

## Official updates (Watch, 2026-11-06)

- This changes two old rules. Public listing **pages** from official hosts are now read (feeds every
  3 hours, pages twice a day, `src/lib/watch/`), and the **bell also carries** official updates, which
  used to live only on the board. The chat never sends a notification; publishing does, by code.
- Who gets what is fixed in `src/lib/watch/recipients.ts`. Important (due date, penalty, law in force,
  form change): one bell row per person at publish. Normal: one daily summary row per person
  (`watch-daily-summary`, 18:00 IST). Staff only (NFRA, ICAI): stays with staff. The model does not
  choose: its output has no importance field. A reviewer may change it before publishing.
- A clean update gets a staff-only board row at once with `unreviewed` set, so staff see it marked
  "Not yet reviewed" and it pops up for them. Publishing opens the **same row** to its audience, so
  staff get no second popup. `announcements.audience` is `staff` or `everyone`; `visibleTo` filters
  list, head and client unread count. A failed code check (`needs_attention`) is not posted at all,
  and cannot publish until a reviewer edits it or accepts the flags after reading the source.
- The head poll fingerprint includes `latestUpdatedAt`, because publishing changes a row without
  adding one. Bell rows carry no engagement (`engagementId: ''`).
- Source health: `watch.alert` bell rows go to super admin, admin and manager once, when a source's
  health changes to empty, stale, failing (3 in a row) or blocked. A blocked source is never retried
  until a person presses Check again, and it goes to manual intake.
- GST: `cbic-gst.gov.in` stopped in 2022 and the GST Council's CGST lists lag by over a year, so all of
  them show `Out of date`. Current GST notifications come through manual intake until CBIC has a plain list.
- RBI: `rbidocs.rbi.org.in` answers with a bot check, so a PDF-only paper fails with the upload message.
  Papers with text on their `NotificationUser.aspx` page are read from there.
- Ported from the old `feat/ask-feeds-whatsapp` watchers (12 Dec 2026, not yet tried against the live
  sites): DGFT public notices, circulars and trade notices (same table as notifications); EPFO's notices
  feed, where the new site posts its circulars (the circulars page had nothing after March 2026); and
  Telangana Commercial Taxes "Announcements" (undated PDFs, so the first check is the baseline).
- Still manual, each waiting on an owner decision: CBIC GST papers (the old branch read the portal's
  internal JSON API and shipped the Sectigo intermediate the server leaves out), GST portal news (needs a
  real browser to pass an F5 bot check, which Watch never does), and MCA through the e-Gazette (a
  browser click-through, plus a Let's Encrypt chain the server leaves out).
- Due-date changes: publishing writes `reg_calendar_proposals` in its own transaction, and only a reviewer's
  approval moves rows (`moveFilingPeriod`). The due date is part of the instance's unique key, so a moved row
  would come back beside itself on the next generation. `systemGenerateComplianceInstances` runs approved
  changes through `withCalendarChanges` for that reason, and filed rows stay on their date. The browser-computed
  filings and the statutory calendar read the same changes (`/api/watch/proposals?applied=1`). An update naming
  no filing proposes nothing: the review dialog says so, and the reviewer names the form and period in the summary.
- Affected clients come from `affected.ts`: a named filing means clients with it open, else the area and
  registrations. A person sees names only in their scope, with the firm-wide count beside them.

### Wiring the official alert mailbox

Nothing is wired yet and no AWS change has been made. `POST /api/watch/mail` answers 404 until `WATCH_ENABLED`,
`WATCH_ALERT_MAILBOX` and `WATCH_ALERT_TOKEN` are all set. The relay needs a place that keeps the raw message:

1. Point the portals' alert subscriptions at one firm mailbox, and put its address in `WATCH_ALERT_MAILBOX`.
2. SES inbound is the plain route: a receipt rule stores the raw message in S3, and a small function posts those
   bytes to the endpoint. A Microsoft 365 shared mailbox also works if the relay fetches the MIME content, as
   its normal mail body drops the headers.
3. Post the raw RFC 5322 text, at most 2 MB, with `Authorization: Bearer <WATCH_ALERT_TOKEN>`. Keep header order,
   as the top `Authentication-Results` line must be the one your own receiving server wrote. Send one real alert
   and one forged From line through before relying on it, because this check has only run against local requests.
4. Answers: 201 queued, 200 with `duplicate`, 422 refused. A refusal is logged in `reg_noise_log` as
   `sender_not_allowed`, `not_authenticated` or `no_text`, and retrying it does not help. To add a sender domain,
   edit `OFFICIAL_MAIL_DOMAINS` in `src/lib/watch/mail-parse.ts`.

A mail with text of 500 characters or more, or with no link, is read as it stands. A shorter one with an official
link reads the link, so a portal that refuses the reader fails with the message to upload the PDF. Staff can
paste a mail in Add update. A paste keeps the sender allowlist but not the server check, as headers rarely survive
a copy, and a person is vouching for it.

## Pre-incorporation direct flow events (2026-10-13)

- New events `step_submitted`, `step_waiting_on_lead`, `step_reopened`. Bell recipients for
  these and for the board resolution (`lead_requested_review` / `review_rejected` on `pre-2`,
  `board_resolution_shared`) come from one pure table, `directFlowBellAudience` in
  `engagement-event-fanout.ts`; the actor is excluded and each person gets one row.
- Bell text: title `{Step} submitted`, body `{Name} ({Client | Project Lead}) submitted this
  step for {Company}.` The actor name travels in `NotifyInput.actorName/actorRole`, not a column.
- Kinds reused: `checklist.submit` (submitted, waiting on lead), `checklist.unlock` (reopened).
- Client-side diff toasts (`diffChecklistForNotifications`) emit one "{Step} submitted" toast
  for a direct-flow step and skip the deliver / review / accept rules there.
- Autosave still sends nothing: direct-flow lead patches cannot carry review stamps
  (stripped in `POST …/checklist`), so `leadManagerRequestNotifyPlan` never fires.

## The client's approval round reaches the bell (2026-11-03)

- `approvalBellLines` (pure, `engagement-event-fanout.ts`) decides the bell rows for the client's
  approval round. Before this, `phase_approved`, `client_change_requested` and
  `step_awaiting_client_approval` only mailed; none of them wrote a bell row.
- New event `client_approved_step`: the client approved one step that did not finish a phase.
  Leads and managers get "{Step} approved" (bell only, no mail). The approve route sends it when
  `clientApproveStep` returns neither `phaseCompleted` nor `alreadyApproved`; the phase case keeps
  `phase_approved` (mail + now a bell row). A repeated approve sends nothing.
- `client_change_requested` → leads and managers ("Change requested", with the client's note);
  the timeline variant passes `requestLabel: 'the timeline'`.
- `step_awaiting_client_approval` → the client ("Ready for your approval").
- `POST /api/client/steps/:id/files` (a file the firm asked for, uploaded from the step page) now
  fires `client_uploaded` like the Documents-page upload: bell + mail to leads and managers. Undo
  sends nothing.
- Direct-flow Submit by the client already reached the lead (`step_submitted` /
  `step_waiting_on_lead`); unchanged.

## Milestone-only step notifications (12 Dec 2026)

Owner decision (Farhath, 12 Dec 2026): a pre-incorporation step submit sent a pop-up to the client,
the lead, the managers and the admins, and an email, for every minor step. That was too much noise.

- The list is `MILESTONE_STEP_IDS` in `src/lib/notifications/step-milestones.ts`: `pre-2` Draft
  Board Resolution, `pre-3` Signed Board Resolution, `pre-5` Name Approval, `pre-10` SPICe+ Filing,
  `pre-11` MCA Remarks, `pre-12` Certificate of Incorporation. Do not write the list anywhere else.
- `isProgressOnlyStepUpdate(event, itemId)` is true only for `step_submitted` on a `pre-` step that
  is not a milestone. Requests to act (`step_waiting_on_lead`, `step_reopened`, approvals, send-backs,
  change requests, steps that open) are never progress updates and keep their pop-up and email.
- A progress update still writes the bell row for every party, but the row carries `quiet: true`
  in its JSON payload (`notifications.description`, no migration). `isLivePopupCandidate` skips a
  quiet row, so it stays unread in the bell with no genie pop-up. The client's realtime toast
  (`use-activity-feed.ts`) skips a quiet draft too.
- A progress update sends no email: no staff Resend email for a client's submit, and no client
  "Send email" draft for a lead's submit (`opensClientOutgoingDraft` returns false, so the submit
  runs after the response).
- Each person can choose **Milestones only** (default) or **All updates** in Profile ›
  Notifications (clients: Settings › Notifications). It is stored as the key `allStepPopups` in the
  `notification_prefs.email` jsonb (no migration). The fan-out reads it with
  `systemAllStepPopupProfileIds` and leaves the row loud for those people. If that read fails, the
  rows stay quiet. The choice brings back the pop-up only, not the email.
- Gotcha: the "step emails are locked on" rule elsewhere in this file still stands for other
  events. For minor direct-flow submits the owner chose milestones only (12 Dec 2026).

## Registrations and compliances plan (12 Dec 2026)

Owner's plan: every notice is **major** (pop-up, and email where the event mails at all) or
**minor** (bell only, unread, silent, no email). "All updates" brings minor pop-ups back, never the
email. Requests to act are always major. The table lives in `step-milestones.ts`.

- `engagementEventWeight(event, itemId)`: minor = `step_submitted` on a non-milestone `pre-` step,
  and `review_accepted` on a `reg-` step (the client's turn arrives as its own
  `step_awaiting_client_approval`, which stays major). `isProgressOnlyStepUpdate` reads it, so
  `notify-engagement-event.ts` needed no change. `opensClientOutgoingDraft` returns false for every
  minor update.
- Compliance tasks (`compliance.task`): `notifyTask` takes an event; `complianceTaskNotice`
  (`src/lib/compliance-tasks/notice.ts`) builds title, body, weight and detail. Minor = approved,
  comment; major = created, assigned, submitted, sent back (note → Reason), client upload. Minor
  rows are quiet unless the person chose All updates.
- No event or kind yet for: application filed with ARN, return filed with acknowledgement,
  registration granted, department query or rejection. Filing overdue is `compliance.reminder`
  (already loud).


## Channel rules: act now, major steps, quiet hours, send-backs, history (12 Dec 2026)

Owner answers Q8, Q9, Q10, Q11 and Q13 (Farhath, 12 Dec 2026). Branch `claude/notif-rules`.

**Q8. WhatsApp only for "act now".** `src/lib/notifications/act-now.ts` holds the one rule,
`needsActionNow({ event, daysToDue })`. A notice is "act now" when an approval waits on the
recipient, work was sent back to them, an item of theirs is overdue or due today, or the client
has to do something. Every other notice goes by the bell and email only. The gate is in
`queueWhatsAppSend` (`src/lib/notify/send-whatsapp.ts`), the one WhatsApp entry point. A notice
that fails the rule is not queued, and a `notification_deliveries` skip row with
`skip_reason = 'not_act_now'` records it. Effect today: `coi_issued` and `document_delivered`
(news) and `compliance_due_monthly` / `_quarterly` (sent 5 or 7 days ahead) no longer go by
WhatsApp. `compliance_overdue`, `client_reminder` and `welcome` still go. No WhatsApp templates
exist yet for approvals and send-backs, so those "act now" kinds still have no WhatsApp message.
The email is never removed.

**Q9. Major steps.** `majorStepsFor(firm?)` in `step-milestones.ts` returns `DEFAULT_MAJOR_STEPS`,
one fixed list per area: `incorporation` (the six milestones, `MILESTONE_STEP_IDS`),
`registrations` (`needs-you`, `filed`, `query`, `approved`, `rejected`), `compliances`
(`submitted`, `filed`, `acknowledged`) and `complianceTaskEvents`. It takes firm settings but
ignores them today; a per-firm list can be added later in that one function. Read the list only
through `isMajorStep`, `registrationStatusWeight`, `statutoryStepWeight` and
`complianceTaskEventWeight`. No event emits the registration or statutory weights yet.

**Q10. Quiet hours and the 9 AM digest.** `src/lib/notifications/quiet-hours.ts`. From 20:00 to
08:00 India time, an automatic notice that is not urgent is not sent by email or WhatsApp. It is
written to `notification_holds` (migration `0086_notification_holds`), and the morning digest job
(`src/jobs/morning-digest.ts`, cron `TZ=Asia/Kolkata 0 9 * * *`) sends each address one email
(`digest.morning`) that lists what was held, then releases the holds. The bell is not gated.
- Urgent means only "the item falls due today (India date)". An overdue item, an approval, a
  send-back or an escalation is not urgent at night.
- Email: `sendEmail` holds a mail only when its purpose is in `isHoldableEmailPurpose` (`progress.*`,
  `alert.*`, `approval.*`, `escalation.*`, `board_meeting.reminder.*`, `request-list.reminder`,
  `compliance.reminder`, `tasks.assigned`, `step_opened.client`, `expiry.alert`). A caller with a
  due date passes `dueDate`, so an item due today still goes. Codes, invites, welcome mail, a mail
  a person sends (Remind, Send email, Ask), Outlook own-mailbox sends and the digests are never held.
- WhatsApp: `queueWhatsAppSend` holds the nudge as a digest line to the person's email. A nudge a
  person starts (Remind) is held too at night; its email is not.
- If a hold cannot be written, the mail or nudge goes as before. A held mail returns
  `{ ok: true, held: true }`; callers that toast "sent" do not tell it apart yet.
- A failed digest send un-claims its holds, so the next digest carries them. A second run the
  same morning finds nothing. `NOTIFICATION_QUIET_HOURS=off` turns holding off (the test setup
  sets it). The per-person WhatsApp quiet hours (21:00 to 08:00 by default) still apply on top.
- The per-person opt-in daily digest (`src/jobs/daily-digest.ts`) is unchanged and separate.
- Jobs that send reminders or escalations (the approvals work) are covered when they send through
  `sendEmail` with an `alert.*`, `approval.*` or `escalation.*` purpose.

**Q11. Clients do not see internal send-backs.** Audit of every path (12 Dec 2026). Already safe:
bell and email fan-out and compose drafts (`isInternalSendBack`, PR #139), WhatsApp (no send-back
template), checklist state for the client (`redactChecklistSliceForViewer`), the client toast,
the client audit trail (allowlist leaves out `review.*`), task comments and events marked internal,
and the task review note. Three leaks were closed: a client-visible compliance task showed
"Rework required" (now `stageForViewer` shows "In progress"); the statutory filing detail showed
"Rework required" and the history line "Sent back for rework"; `/api/filings/events` returned
that line to clients (`clientVisibleFilingEvents`). Exports read `listTasks`, so they follow.

**Q13. One year of history.** `src/jobs/notification-retention.ts` (cron
`TZ=Asia/Kolkata 30 3 * * *`) calls `systemDeleteNotificationsOlderThan` with a cut-off 365 days
back. It deletes bell rows only, 1,000 a statement, up to 200 statements a run, by the new index
`notifications_created_idx`. Nothing else is deleted: not `notification_holds`, not delivery rows,
not audit events.
