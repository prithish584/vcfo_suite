# MIS notes

The MIS and profitability feature: one book per client firm, one draft per month built from two
files people download (the Tally trial balance and the entomo timesheet report), published as
numbered versions, with AI CFO notes and a monthly email. Spec: `docs/specs/mis/PLAN.md` and
`WIREFRAMES.md`; build log and decisions: `docs/specs/mis/loop/`. Code: `src/lib/mis/` (pure
domain), `src/db/repositories/mis/` (the seam), `app/api/mis/` (routes), `src/views/mis/` (one
page, `MisManager`, for every staff role) and `src/jobs/mis-notes.ts`.

## Reading the files

- **entomo timesheet.** The report has one sheet per month, named like `APR'26`. Its header row
  holds `Employees Name `, `Gross Earnings ` and `Timesheet Hours ` with trailing spaces, so the
  reader trims and lower-cases every header before matching. Every other column is a client,
  internal or pre-sales column of hours. When the file holds several month sheets the reader asks
  which one (`sheet_not_found`).
- **Excel error cells.** A cell holding `#N/A` or `#REF!` comes back from exceljs as an object, not a
  string. `cellText` reads such a cell as empty; without that guard it turned into "[object Object]".
- **The allocation sheet.** The "Sevice Line Alloc" sheet (the spelling is the client's) is only
  accepted when it has the Department and Revised Category columns. Without that check the reader
  picked the month's timesheet sheet instead. The category maps to a service line by its code; a
  sub-line after a dash ("BSS - HR Ops") is kept as the sub-line.
- **Tally trial balance.** The month amount is Dr − Cr. The closing balance has no sign in the
  export, so the sign is worked out: if |opening + month − closing| < 1 or |−opening + month −
  closing| < 1 the closing is positive, otherwise negative.
- **exceljs and zero formulas.** exceljs drops a cached formula result that equals 0. The golden
  script (`npm run mis:golden`) treats a formula with no result as 0. The real pilot workbooks stay
  local under the uploads folder and are never committed.

## Matching people and ledgers

- Ledger names and employee names are keyed in lower case with runs of spaces collapsed
  (`ledgerKey`), as the workbook's TRIM did. Employee name keys also drop punctuation, so
  "A. Rao" and "a rao" are one key.
- Employee codes are compared with leading zeros ignored, so `068` and `68` are the same person.
- A name seen in a timesheet that is not in the master can be saved as an alias of a known person.
  An alias that already belongs to someone else is refused (`alias_taken`).
- A person's service line is fixed from a month onwards (an employee period row); the clients
  they work for change every month and come only from the timesheet hours.

## AI CFO notes

- The model path is `mis_notes` in `src/lib/ask/paths.ts`, so the Ask token report counts it and
  `ASK_KILL_PATHS=mis_notes` switches it off. The daily Ask token budget applies; with no provider,
  the path switched off or the budget spent, Generate answers `ai_unavailable` and the card offers
  only "Write my own".
- Only month totals and per-customer figures go to the model, never a person. Customer names are
  masked on the way out and restored in the reply.
- The number check (`notes/number-check.ts`) passes a figure when a fact of the same kind equals it
  within half of the last digit written: "₹97.7 L" allows ±0.05 lakh, so lakh is ×1e5 and crore
  ×1e7. A further 0.05% of the fact is allowed for rounding. Amounts are compared by size, so
  "lost ₹21.4 L" passes for a negative EBITDA. Years from 2000 to 2100 and bare whole numbers
  below 32 are skipped as words, not figures. A draft that fails is marked `[!!]` and cannot be
  accepted until someone edits it; an edited or hand-written note is not checked.
- Generate queues the Inngest event `mis/notes.generate`. When Inngest cannot be reached the run
  happens in the route's own process (`queueMisNotes`), so local development works without
  `npm run inngest:dev`.

## Tests

- Route tests in `tests/mis/` start with `// @vitest-environment node`. Under jsdom a multipart
  form body never resolves and the test hangs.
- Repository tests use the fake database in `src/db/repositories/mis/test-db.ts`: mock
  `@/db/client` with its `dbModule`, queue results in `state.results` in the order the queries
  run, and read the writes from `calls`.
- `DashDataTable` renders each row twice (desktop and phone), so tests use `getAllByText`.

## Page and bundle

- `src/lib/mis/salary-columns.ts` holds the column order shared by the Salaries tab and the
  salaries sheet. It is a file of its own so the client view does not import `xlsx.ts`, which
  would pull exceljs into the browser bundle.
- The send statuses (sent, failed, sending) use `Chip` with `raw`. Without it the chip turns
  "sent" into its six-word form, "Waiting".
- The salaries sheet export holds each person's pay, so it is for the book's manager and the
  firm-wide admins only (403 `manager_only`). Editors see totals only everywhere.

## Importing the "Sevice Line Alloc" sheet

- The import makes the employee list match the sheet: it adds new people, updates the rest (a new line, sub-line or department becomes a period from the month on screen), marks as left from that month anyone active who is missing, and makes active again anyone left who is back. Nobody is deleted.
- Import the sheet on the month the changes start; the people marked as left stop counting from that month.
- An empty sheet is refused (`no_rows`), so a wrong file cannot mark everyone as left.
- The sheet needs the headers Employee Name, Department and Revised Category (Employee ID is optional) in its first 20 rows, on any tab.

## Uploads (the header's Upload data menu)

- Every upload is in **Upload data ▾** in the page header (owner, 1 Dec 2026: the "Data for <month>" card did not look good). The menu (`src/views/mis/uploads/UploadMenu.tsx`) groups Timesheet (Upload entomo, Upload Zoho export, Sync from Zoho), Trial balance (Upload Tally) and Client revenue (Upload Tally sales register, Upload Zoho sales export); each group heading names the month's applied file. **Files this month** opens the month's uploads in a dialog.
- The file just uploaded, and the cards for anything new in it, show on the Dashboard (`DataCards`); `MisManager` holds the staged file per book and switches to the Dashboard when an upload lands. The `heading` flag on an `ActionMenu` item draws a group heading.
- Upload Zoho export reads the same timesheet columns as the entomo sheet and is stored with `stats.source = 'zoho'` (the upload form's `source` field; anything else is 400 `bad_source`).
- Sync from Zoho calls `POST /api/mis/books/:id/months/:month/zoho-sync` (`src/lib/mis/sources/zoho.ts`). Until a book has `settings.zohoTimesheet` it answers 409 `zoho_not_set_up`, shown as a toast; the reader for each kind of Zoho source plugs into `READERS` once the owner says where the sheet lives.

## The three dashboard sections and View as

- The Dashboard shows the month in three columns (owner, 1 Dec 2026): **Organisation level**, **Client level revenue** and **Service line revenue**. Each has a **View as** menu (Bar graph, Donut chart, Crypto line). The figures for all three come from `src/lib/mis/sections.ts`, which the page, the Excel report and the PDF share; change a figure there, never in one output.
- The choice is per viewer, kept in localStorage under `vcfo.mis.views` (`src/hooks/use-mis-views.ts`), and travels to the export as `?views=org:line,clients:bar,lines:donut` (`src/lib/mis/views.ts`). Nothing about it is stored on the server, so an emailed report uses the defaults.
- Every amount is exact (`exact()` in `src/lib/mis/format.ts`: ₹45,26,384 or ₹45,26,384.37). `short()` (lakhs and crores) stays only for the email subject.
- The bar graph on the page is a ranked list of bars with the exact amount beside each, not `DashBarChart`: in a third of the screen recharts drops its axis labels. The crypto line has a `compact` mode for a column (`DashProfitLine`).

## Client revenue (the sales file)

- The "Data for <month>" strip has a **Client revenue** row: **Upload Tally sales register** or **Upload Zoho sales export**. Both go to `parseClientRevenue` (`src/lib/mis/sales/parse-client-revenue.ts`), which tells them apart by the header row ("Voucher No." is Tally, "Customer Name" is Zoho). Upload kind is `sales`; a CSV is accepted for Zoho.
- Tally revenue is the register's **Value** column (before GST), read by the receivables parser (`valueInr`); without a Value column it falls back to Gross Total and warns. Zoho revenue is **Sales** (without tax), else Sub Total, Item Total, Amount or Total; Sales With Tax only as a last resort, with a warning.
- Revenue per client is kept in the upload's `stats.parties` (jsonb), so this needed no migration. `mergeClients` (`src/lib/mis/clients.ts`) joins parties to the timesheet's clients on a key with company suffixes removed; a short name joins a longer one only when exactly one party fits it, else the two stay apart. A client on one side only keeps its row.
- Without a sales file the section is titled **Client level cost** and shows hours and staff cost. A Zoho Books live sync can replace the upload once Connect Zoho is set up.

## Service lines and new people

- SBC's lines are **Business Support Services (BSS), Talent Acquisition (TA), Real Estate (RE) and Consulting**, with **Corporate** as the overhead pool (`src/lib/mis/service-lines.ts`). A new book starts with them. For an older book, **Use SBC's four lines** in the Service lines dialog renames matching lines, adds the missing ones and marks any other revenue line (such as Advisory) to be retired; the manager sees it before Save and can press Keep. A retired line (`active: false`) keeps its past months and leaves the pickers.
- Every "service line" picker lists the revenue lines first and the overhead pools in their own group (`LineOptions`).

- Full names are set once in the **Service lines** dialog on the Employees tab (managers); codes of saved lines cannot be changed, because lines are saved by code.
- The **Service line needed** card lists every active person with no line, with a guess from the sheet's category; Save all writes each line from the month on screen.

## The Excel report

- `src/lib/mis/report/workbook.ts` builds the one-page report from a published snapshot; `charts.ts` writes native chart XML and `inject.ts` adds it to the .xlsx exceljs wrote (exceljs cannot write charts).
- `<drawing>` must sit after `pageSetup` and before the sheet's own `extLst`. Data bars write an `extLst` inside each conditional-format rule, so placing `<drawing>` before the first `extLst` found puts it inside a rule and LibreOffice drops every chart; `insertDrawingElement` skips nested ones.
- LibreOffice draws the per-segment line colours (`c:dPt` with a line) as one colour; Excel draws each segment in its own colour. Check a sample with `soffice --headless --convert-to pdf` when changing the layout.
- The chart numbers live in hidden columns O–T of the MIS sheet (organisation O/P, clients Q/R, service lines S/T), not on a second sheet: some viewers (previews, Google Sheets, WPS) show a hidden sheet as its own page. Charts set `plotVisOnly` to 0 so they still draw hidden cells.
- Download: **Export ▾** on the header (PDF, Excel, or both). `GET /api/mis/books/:id/export?kind=report|pdf&version=<id>&views=<org:..,clients:..,lines:..>`. Salary detail is added to the Excel only when the caller manages the book; the PDF never has it. The menu fetches each file and saves it as a blob (`saveBlob`): two plain link clicks in a row cancel each other, which lost the PDF.
- The PDF (`src/lib/mis/report/pdf.tsx`, @react-pdf) is A4 landscape: KPI tiles, the three sections as three columns, then the CFO notes. It uses the built-in Helvetica, which has no ₹ glyph, so amounts print as "Rs 45,26,384.37"; registering a Roboto TTF would bring ₹ back. It is made in the request, like the Excel report (a page takes about 0.2 s).

## Who can use MIS (the MIS team)

- Access follows the app role: firm-wide admins manage every book, a manager the books they started, anyone named in `mis_book_editors` that book only.
- The MIS team (`mis_team_members`, migration 0076) adds staff who manage every book whatever their role, inside MIS only. A client, partner or developer is refused even if listed.
- An admin adds and removes members from the "MIS team" button on the MIS page. From a shell, through the SSM tunnel: `npm run mis:team -- add <email>`, `-- remove <email>` or `-- list`.
- A person needs a staff login first (`no_account` otherwise): invite them from Firm people, then add them.
- Never write a member's address in the repository; it is public.

## Deploying

- Migration `0075_mis` is additive (eighteen new tables). It has not been applied anywhere yet.
  Before the build that holds it is deployed: snapshot RDS, apply it with `npm run db:migrate`
  through the tunnel, then run `npm run db:migrate-demo:prod` for the demo database.
- Sending uses the sender's own Outlook connection (`assertOutlookReady`), so each manager connects
  Outlook once before the first send.
