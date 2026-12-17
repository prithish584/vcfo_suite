# Client onboarding

Existing clients join VCFO Suite at the phase where SBC's work starts: Incorporation, Registrations or Compliances.
The onboarding page (`src/views/onboarding/`, one view for admin, manager and lead) walks one project through eight steps:
start point, registrations held, compliance profile, build calendar, import tracker, past filings (before go-live),
attach evidence and mark live. The page calls the track-from month the **go-live month**.

- **Start point.** A Registrations or Compliances start closes the skipped checklist steps as "Done before onboarding".
  A Compliances start records each held registration as completed with its number and date.
- **Calendar.** `engagements.compliance_start_on` (track-from) replaces the 12-month look-back. Monthly rows start at the
  track-from month; other rows start where the due date is on or after the first day of the next month.
- **Compliance profile.** `engagement_obligations` holds include and exclude rows per project. Opt-in obligations (PT, NPS,
  Softex, MPR, 24Q, 26Q, Form 16A and others) are generated only with an include row. The generator reads the profile
  through `systemObligationProfiles`.
- **Tracker import.** The firm's monthly tracker workbook (`Compliance_<client>_….xlsx`) is previewed, then published by
  a manager or admin. Filed dates go through `markFilingFiled`; a filing already filed with another date is a conflict and
  is never overwritten. Unmapped rows save a firm-wide alias.
- **Past filings (before go-live)** (migration 0089). `compliance_history` keeps work done before the go-live month: one
  row per project and period key (same keys as the live calendar), with filed date, reference, an https proof link and a
  note. It is a record only: no calendar row, task, reminder or agent run comes from it. Staff add rows by hand on step 6
  (`/api/engagements/:id/history`); admins and managers remove them. A period must end before go-live and must not be in
  the live calendar. When a tracker is published, its "Before go-live" rows that name a filing, a period and a filed date
  are saved as history (`saveTrackerHistory`, outcome `history`); a period already in history with another date is never
  overwritten. Code: `src/db/repositories/compliance-history.ts`, `src/lib/onboarding/history/period.ts`.
- **Evidence.** A crawl lists the files under `<client>/*- VCFO/Statutory Payments & Filings` from the track-from month.
  The VCFO folder may end in " - VCFO", " VCFO" or "_VCFO", and the statutory folder may be named "Statutory Payments
  & Filings" or "Statutory Compliances" (16 Dec: Acumatica's `Acumatica_VCFO/Statutory Compliances` was missed, so its
  tracker was not found and no filed dates loaded). The tracker import lists the same folder.
  A manager approves the list; apply copies each proof to S3 with its SharePoint link, stores the ARN or challan details,
  and fills a filed date only where the tracker left it blank. Runs act as the person whose Microsoft 365 connection reads
  SharePoint.
- **Mark the rest filed on the due date** (owner answer 6). For a chosen month range, open filings with no tracker date
  and no proof get filedOn = due date (never a future date) and the note "Assumed filed on the due date at onboarding; no
  proof found. Correct this if the real date differs." It never touches a filed row.
- **Client messages.** `CLIENT_MESSAGES` unset or `off` blocks every email and WhatsApp to a non-firm address
  (`src/lib/notify/outbound-gate.ts`). Firm domains (`FIRM_EMAIL_DOMAINS`, default `sbcllp.in`) and the exempt purposes
  (`OUTBOUND_EXEMPT_PURPOSES`, default `receivables,invoices,mis`) still send. While it is off, client sign-in emails and
  WhatsApp codes to client addresses are blocked too; use firm plus addresses such as `name+client@sbcllp.in` for testing.


## Onboarding loader (one project, from the command line)

`scripts/onboarding-load.ts` onboards one existing project from its SharePoint folder without anyone clicking through the
page. It runs the page's repository functions in the page's order, as a named admin or manager:

1. Start point and registrations held, and the compliance profile they imply.
2. Profile exclusions from the input file (for example ESI when the client files none).
3. Build the calendar from the track-from month.
4. Import the tracker, switch on every filing it names, and publish its filed dates.
5. Crawl the evidence folder, approve the list and attach the proofs (copied to S3, with the SharePoint link).
6. Mark the rest of a month range filed on their due date (owner answer 6), with a note.
7. Mark the project live when nothing is in conflict (or with `--mark-live`).

It never overwrites work, sends nothing, and a second run changes nothing already done. Without `--apply` it only reads.

```bash
npm run onboarding:load -- --as admin@vcfo.local --input client.json --tracker tracker.xlsx         # local
AWS_PROFILE=vcfo npm run onboarding:load:prod -- --as <admin email> --input client.json             # production, dry run
AWS_PROFILE=vcfo npm run onboarding:load:prod -- --as <admin email> --input client.json --apply     # production, writes
```

The input file holds client data, so keep it outside the repository:

```json
{
  "project": "<part of the project name, or its slug>",
  "startPoint": "compliances",
  "trackFrom": "2026-04-01",
  "incorporationDate": "YYYY-MM-DD", "cin": "…", "pan": "…",
  "registrations": [{ "kind": "gst", "number": "…", "date": "YYYY-MM-DD" }],
  "exclude": [{ "obligationId": "labour-esi-return", "note": "…" }],
  "dueDateFallback": { "from": "2026-04", "to": "2026-05", "includeWithProof": true }
}
```

- `includeWithProof` also marks filings whose proof was attached but showed no filed date (for example a GSTR-3B or
  PF return PDF), with the note "Proof attached at onboarding, but no filed date could be read from it." The page has the
  same choice as a tick box. WebPT needed it: 10 April and May filings had proofs but no readable date.
- A rerun is safe: steps already done are skipped, and step 6 only touches open filings.
- If a tunnel from an earlier run still holds port 15432, the wrapper now stops at once and says so, and closing a
  tunnel also stops its session-manager-plugin.
- Registration kinds: `gst`, `tan`, `pf`, `esi`, `pt`, `se`, `iec`, `stpi`. Numbers already recorded on the project win.
- SharePoint is read with a person's own Microsoft 365 connection. The `--as` person's is used when it may read
  files; otherwise the first admin or manager whose connection may. `--graph-as <email>` names the person, and
  `--tracker <file.xlsx>` reads the tracker from disk instead.
- In production, `scripts/demo-prod.mjs --onboard-load` opens the SSM tunnel and reads, from the App Runner service,
  the SharePoint and Microsoft 365 settings and the AUTH_SECRET values the app seals tokens with. They go to the child
  process only and are never printed. CLIENT_MESSAGES is forced off.

`npm run db:migration-status:prod` (read-only) prints, for the main and the demo database, the migrations applied
and the ones still to apply.

## Loader: filling the client's details (13 Dec 2026)

- `--fill <file>` fills company, capital, office, director and subscriber fields from a file of checked
  values, through Ask VCFO's own fill path (`scripts/onboarding-load-fill.ts`). It saves one card and
  accepts it, so every write is checked by the screen's rules, audited, and can be undone from the card.
- Run it with `--fill-as lead`. The screen gives most checklist fields to the project lead, so an admin's
  fill is held ("The project lead fills this field"). `lead` picks the project's primary lead.
- `--no-live` never marks the project live. Without it the loader marks live whenever no row is in
  conflict, which skips the owner's review.
- A file field takes an attached file, not a link: the loader lists the links to attach by hand.
- "NA", "Nil" and "-" in a workbook are read as no value.
- Fixed on the way (they affected Ask VCFO's fill too): a row held until another answer is given is
  released when the same card gives that answer, and the answer's row moves first; fields on the
  directors' and subscribers' lists (`pre-15.directors.*`, `pre-16.subscribers.*`) belong to that
  person; options match "United States", "Indian", "Electricity bill" and "Driving License"; a foreign
  director's passport is not held to the Indian shape; applying a card loads only its action's area.

## Long codes kept exact (16 Dec 2026)

- A 17-digit ESIC code read as a number loses its last digits (Acumatica's ESI code was saved rounded on 13 Dec).
  `src/lib/exact-number.ts`: `parseJsonExact` reads the loader's `--fill` file keeping long numbers as their digits;
  `exactNumberText` refuses a number that is already inexact. A workbook cell holding such a number reads as blank in
  Ask (`cellText`), and a stored number that lost digits is not turned back into text (`rowText`), so the field is
  left for a person instead of being filled wrong. Write long codes in a fill file as strings.
