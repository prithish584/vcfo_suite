# SharePoint client folders

Ask VCFO reads a client's folder in the firm's SharePoint (`/Clients/<client>`) when a person asks,
for example "take data of Kestrel from SharePoint". The files go through the drop pipeline
(`docs/context/notes/ask-do.md`), so they end on one review card and nothing is saved until the
person accepts. Built 24 Nov 2026 on `feat/sharepoint`.

## How it connects

- There is no separate "Connect SharePoint" button. The Outlook connection asks for two more
  delegated scopes, `Files.Read.All` and `Sites.Read.All` (`src/lib/outlook/oauth.ts`). SharePoint is
  read as the person, so they see only the folders SharePoint lets them open.
- `outlook_connections.scopes` stores what Microsoft granted. A row made before 24 Nov 2026 has null
  there: its refresh keeps asking for the four older scopes only, because a refresh that asks for a
  scope the person never consented to is refused, and that would stop their email too. Such a person
  sees "SharePoint: Needs reconnect" in Settings, Email, and the chat tells them to reconnect.
- The two file scopes are asked for only while `SHAREPOINT_SITE_URL` is set, so the code can ship
  before the Azure app has the permissions. Add the two delegated permissions to the Azure app
  registration first, then set the site URL, or the reconnect fails at Microsoft's consent page.
- `SHAREPOINT_SITE_URL` and `SHAREPOINT_CLIENTS_PATH` (default `/Clients`) say where the folders are
  (`src/lib/sharepoint/config.ts`). With no site URL, SharePoint is hidden everywhere.
- The path may start with a document library's name. SBC's folders sit at site
  `https://steadfastconsultants.sharepoint.com/sites/steadfast_files`, library "SteadFast", folder
  "Clients", so production sets `SHAREPOINT_CLIENTS_PATH=SteadFast/Clients`. `libraryCandidates`
  (`src/lib/sharepoint/library.ts`) first tries a library named by the first segment (display name or
  URL name) with the rest of the path, then the default library with the full path. Both values are
  Terraform variables in `infra/sharepoint.tf`, set in `infra/terraform.tfvars`.

## How a fetch runs

- `sharepoint.fetch` is a T1 action in `src/lib/actions/sharepoint/`. The chat picker
  (`src/lib/ask/do/pick-action.ts`) locks the client inside the person's scope first and then calls
  `startSharepointDrop` (`src/lib/sharepoint/start-drop.ts`). No Graph call happens for a client the
  person cannot reach.
- The project's folder: the stored link on `engagements.sharepoint_*` when it still opens, else the
  one folder under Clients whose name matches the client without suffixes
  (`src/lib/sharepoint/match.ts`), which is then linked. Two or no matches are never guessed: the
  chat asks the person to pick the folder in the SHAREPOINT control on the project's head
  (`SharepointFolderControl`, route `GET/PUT /api/engagements/:id/sharepoint`). Only a folder
  directly under Clients can be linked.
- The drop job has a first step, `dropPullStep` (`src/lib/ask/drop/sharepoint-pull.ts`), that walks
  the folder and its sub-folders and copies each file into the drop as an `ask_attachments` row with
  the SharePoint path as `relative_path`. Every later step is the upload path unchanged. The drop
  limits hold: 50 files, 200 MB, 25 MB a file, the drop's file types. Anything else is listed in the
  closing message with a reason. A retry does not copy a file twice (same path).
- The folder's Graph ids stay on the project row, never in the run state, because the run state is
  masked and a drive id could look like an identity number.
- Reading is read only. One write exists (13 Dec 2026): when `SHAREPOINT_WRITE_ENABLED=true`, a
  proof a staff member uploads on a filing (Proof dialog, `POST /api/client/compliances/:id/proofs`)
  is also saved to `<client folder>/Compliance proofs/<filing name>/` as that person
  (`src/lib/sharepoint/proof-copy.ts`, `graphUploadFile`). A file of the same name is kept and the new
  one is renamed. The item's ids and web URL go on the proof row, so the dialog shows "In SharePoint"
  and the evidence crawl does not copy it back. The flag adds the delegated `Files.ReadWrite.All`
  scope to connect, so add that permission to the Azure app registration first (with admin consent
  where the tenant blocks user consent), then set the flag, then each person reconnects once. The
  app upload never fails because of SharePoint; the toast says why a copy was not saved. Demo logins
  never save to SharePoint.

## Testing

- Unit tests: `src/lib/sharepoint/*.test.ts`, `src/lib/ask/drop/sharepoint-pull.test.ts`, the
  SharePoint cases in `src/lib/ask/drop/run.test.ts` and `src/lib/ask/do/pick-action.test.ts`.
- A real run needs the Azure permissions, the env vars, and a reconnect on the dev server.

## Asking again, and not paying twice (migration 0069)

- `sharepoint_files_seen` holds one row per project and SharePoint item: its content tag (`cTag`),
  the sha256 of its bytes, the attachment it was copied into, and `read_key`, the S3 key of the stored
  read. Repository: `src/db/repositories/sharepoint-files-seen.ts`, scoped by `assertEngagementAccess`.
- A fetch leaves out a file that an earlier fetch read (`read_key` set) and whose `cTag` is the same,
  and only counts it (`walkFolder`'s `isSeen`), so the 50 places go to new files and "ask again"
  moves through a large folder. A file copied but never read (a failed run) is not counted as seen.
- The read step (`dropReadStep`) first looks for a stored read of the same bytes on the same project
  and reuses it with no model call; every new read stores its key on the row.
- A discarded card does not undo "seen": its files are left out of the next fetch. To fetch them
  again, change the file in SharePoint or clear the project's rows.
- A chat message that starts a fetch turns on the progress bar (`AskProvider`, answer with `runId`
  and no `changesetId`); the copy step reports "Copying files from SharePoint, n of N".
- A card's content hash is taken over its rows as Postgres stores them (`createAskChangeset`) and
  skips `undefined` keys (`changeset/hash.ts`); before 64b455b4 a card made in memory could never
  be saved ("This card changed after you saw it").

## The documents in the app join the fetch (PLAN M3 to M5)

- "Fetch Bonterra" and "fill Bonterra into the app" read the SharePoint folder and the documents already in the app
  in one drop: vault documents, checklist uploads, client documents and the final board resolution. The list is
  `listAppDocumentFiles` (`src/db/repositories/client-documents.ts`), built on the person's own Documents tree, so it
  holds only what that person can open. Clients never fetch. The draft board resolution is not read.
- `pullAppDocuments` (`src/lib/ask/drop/app-docs-pull.ts`) adds each file as an attachment row whose `s3_key` is the
  stored file's own key; nothing is copied. The path shown is `In the app/<label>/<file>`.
- The same `sharepoint_files_seen` table remembers them, with the item id `app:<ref>` and the content tag
  `<key>|<size>`. A file read before and unchanged is reused without a download or a model call.
- A SharePoint file read in an earlier fetch is no longer only counted: it becomes a row with no bytes (`s3_key`
  null) whose stored read is merged into the new card, so a refetch shows everything known. The note says "so I
  used what I read then".
- Files from the app and stored reads give values only. They are never filed again, and their project is the one
  fetched.
- When SharePoint is not set up or the folder cannot be found, the fetch reads the documents in the app alone and
  the closing note says "SharePoint was not read: ...". `appDocs: false` keeps the old refusal.
- Files attached to a "fill X into the app" message are read in the same drop (`attachmentIds` on
  `startSharepointDrop`); only the person's own rows that are not in another run are taken.


## Fill everything (feat/ask-fill-everything, 28 Nov 2026)

- A chat fill implies the fetch (`startFetchThenFill` with `implied`) and the fetch has `wholeFolder`
  set: the walk uses `WHOLE_FOLDER_LIMITS` (400 files, 2 GB) and the run gets `ASK_FETCH_MAX_TOKENS`.
  A plain "fetch Bonterra" keeps the drop's 50 files and 400k tokens. The unpack step and the app
  documents use the same larger room for a whole-folder fetch.
- SharePoint's modified time is not stored on the drop's attachments, so "newer" in a conflict comes
  from a version number or a date in the file and folder names (`source-strength.ts`). Storing
  `lastModifiedDateTime` would need a column on `ask_attachments`.
- A file whose name says incorporation data or client details is typed `incorporation_data` even when
  the model says board resolution (`STRONG_TYPE_BY_NAME`), because the sheet's text mentions the
  resolution it feeds and `TYPE_BY_TEXT` would otherwise give it the signed-resolution slot.
- The draft board resolution generator refuses until Client Details is submitted
  (`validateBoardResolutionGeneration`). A fill never submits, so after a first fill the message
  usually says "Client Details must be submitted first"; submit it, then ask to fill again or press
  Generate. A Manual run never renders the .docx (that is slow work for the job).
- Suggested rows are appended to the card with `appendAskChangesetRows`, which needs the card still
  `proposed`; the ladder runs before the fill starts, and only for a new run.

## Fill gaps (feature/ask-fill-gaps, 9 Dec 2026)

Found while filling a real client from its SharePoint folder. Not merged, not deployed. No migration
and no new env var.

- Client Details director slots. A director's name, gender and residency now also fill the matching
  `pre-1` slot (`director{n}FirstName` …), not only Proposed Directors (`pre-15`). `slotTargeter` in
  `src/lib/ask/data-router/plan.ts` finds the slot by name in any word order, or through the `pre-15`
  entry a PAN, DIN or passport number matched. A new person takes the first empty slot (or the slot
  their "Director 2" heading names), and a row raises `directorCount` when the slots pass it.
- One person, one entry. `samePerson` matches names in any word order and case ("Kiran Mehta
  Prakash" is "Kiran Prakash Mehta"). `personTargeter` matches by PAN, then DIN, then passport
  number, then name, then number, before it adds an entry. Two spellings in one run share one entry.
- Foreign mobiles. A director's or subscriber's mobile may be E.164 (`+1 …`, `00 44 …`), stored as
  `+<digits>`. With no country code, or with +91, the Indian ten-digit check still applies
  (`checkMobile` in `formats.ts`).
- Workflow fields. Catalog rules (`filing.*` in `field-catalog/rules.ts`) now cover the SRNs and
  dates a filing answers: name application and approval, SPICe+ and AGILE-PRO-S, DIN allotment,
  PF and ESI codes, ADT-1, INC-20A, INC-22, FC-GPR and MGT-4/5/6. A new document type,
  `filing_record`, covers MCA receipts, approval letters, filed e-forms and EPFO, ESIC or RBI letters.
  The catalog build used to read the digits of a form name as a slot (`mgt4Srn` became `mgt#Srn`), so
  those fields were not writable and MGT-4/5/6 shared one entry; `slotlessFieldId` fixes that.
- A sheet with one column per director ("Particulars | Director 1 | Director 2", or the people's
  names as headings) is read column by column (`parseColumnTable` in `read.ts`), one person a column.
- Attaching files from SharePoint. The fetch already copies each file into our S3 store and the card
  makes `checklist.attachFile` rows. Two gaps are closed: a file an earlier fetch read was joined as a
  stored read with no bytes, so it could never be attached; now a file whose name looks like a
  document an upload field takes (`ATTACHABLE_NAME` in `sharepoint-pull.ts`: PAN, Aadhaar, passport,
  licence, utility bill, photo, COI, NOC, resolution, KYC) is copied again. Its stored read is reused
  by its bytes, so it costs no model call. Such a file (`attachIfEmpty` on the drop) is offered only
  for a field that holds no file yet. A new `photo` document type fills the director's photograph
  (`recentPhotographUrl`). A copy whose read names nobody is matched to a known director by its file
  name or folders (`personInFileName`). The agent's SharePoint tools stay read only; attaching goes
  through the fetch and the card, so every attach is a card row the person accepts.
- A faster whole-folder fill. The pull and the read both go in `byFetchPriority` order
  (`src/lib/sharepoint/priority.ts`): KYC, Basic Data, Incorporation and Foreign Entity Docs first;
  payroll, invoices, returns and archives last. Stored reads go before new files, because they are
  free. Before reading, the fill notes the facts the checklist lacks (`fillTargets` in
  `src/lib/ask/drop/fill-targets.ts`: pre-incorporation facts a document can answer, fields that always
  show, a parent's facts only for a subsidiary). Once every target has a value (a director fact for
  every director), the files not read yet are left out with `ALL_FOUND`. Files are still downloaded
  before reading, so the saving is in model calls, not in downloads. A file's tag is its `cTag`, or its
  `eTag` when Graph gives no `cTag`.
- The fill card. In full-screen Ask with no step page, Fill all (Watch it fill) used to stop with
  "closed before it was accepted". The runner now asks the server to save the step
  (`POST /api/ask/fill/:runId/step` with `action: 'server'`, `saveManualStepOnServer`). Check each page
  still asks the person to open the page. Every open row has Remove (`skipChangesetRow`, status
  `skipped`). A row held because its step is finished says so; an admin or a manager gets Update anyway
  (`updateFinishedRow`), which sets `updateFinished` on the row's target, checks it again and writes
  an `ask.changeset.update_finished` audit line. The row is still saved only when accepted.

## One person, filled once (Dec 2026)

- A fill for one client made 11 directors from a KYC sheet of 4: "Mr. John" and "John Warden" were read as two
  people, and "Mr" was filled as a first name. The person matching now lives in
  `src/lib/ask/data-router/person-name.ts` and `personTargeter` (`plan.ts`).
- Titles (Mr, Mrs, Ms, Dr, Shri, Smt …) are left out before names are compared or split.
- Order of trust: PAN, DIN, passport, personal e-mail, mobile; then the same name in any order and case; then
  "director 2"; then a likely name ("Mr. John", "J. Warden", "Warden John Michael") only when it fits one
  person, with a line on the card saying who it was taken to be. A likely name that fits two people makes
  no entry; the card asks. An entry whose PAN, DIN, passport, e-mail or mobile differs is never taken.
- The fullest names in a run are placed first, so a short name joins a full one and never the other way.
- A KYC sheet with First, Middle and Last Name columns and no Name column is read by code, row by row,
  with the joined name as each row's person; a title row above the header and short rows are allowed.

## Upload mirror (16 Dec 2026, not committed, not deployed)

Every file uploaded in VCFO Suite is copied into the client's own folder under `SteadFast/Clients` on
`steadfast_files`. Nothing in SharePoint is overwritten or deleted. Plan: `/mnt/project-files/vcfo-suite/sharepoint-upload-mirror-plan.md`.

- **Table** `sharepoint_mirrors` (migration `0099_sharepoint_mirrors`, additive). One row per uploaded file:
  `queued`, `done`, `needs_folder`, `failed` or `skipped`. Run 0099 on both databases before the build that holds it.
- **Where a file goes** is decided by `src/data/sharepoint-upload-map.ts` (area to service and topic folder) and
  `src/lib/sharepoint/mirror-path.ts`. Existing service and topic folders are matched by name; a missing topic folder
  is created by the upload; with no service folder the file goes to `VCFO Suite Uploads`. Filing proofs use the same
  `Compliance proofs/<filing>` path as the #149 copy.
- **Who writes**: the app itself (`src/lib/sharepoint/app-token.ts`, client credentials), not a person's Microsoft 365
  token. The admin grants `Sites.Selected` (application) and then Write on this one site:
  `Grant-PnPAzureADAppSitePermission -AppId <client id> -DisplayName "VCFO Suite" -Site https://steadfastconsultants.sharepoint.com/sites/steadfast_files -Permissions Write`.
- **Switch**: `SHAREPOINT_MIRROR_ENABLED=true`, with `SHAREPOINT_SITE_URL`, `SHAREPOINT_CLIENTS_PATH`, a real
  `AZURE_AD_TENANT_ID` (not `common`), `AZURE_AD_CLIENT_ID` and the client secret. Unset means off; uploads still
  queue rows so nothing is lost.
- **Runs**: `mirrorUploadToSharepoint` queues rows and starts them after the response (`after()`), or through
  Inngest (`sharepoint/mirror.run`) when keys exist. Due rows of the same project ride along with the next upload.
  The 15-minute sweep `sharepoint-mirror-sweep` runs only when it is in `INNGEST_CRON_ALLOW`.
- **Status**: the SharePoint popover on the record shows "Upload copies: N saved, …" and Retry
  (`/api/engagements/:id/sharepoint/mirror`). Linking a folder retries the copies that needed one.
- **Not copied**: demo projects and logins, files that came from SharePoint (evidence crawl, onboarding labour
  registers, TDS pulls), knowledge bank, avatars, logos, Ask attachments, exports and generated drafts.
- **Old files**: `npm run sharepoint:backfill-report` lists what was uploaded before the mirror and is not copied.
  It writes nothing.
