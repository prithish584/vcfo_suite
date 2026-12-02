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

## The three dashboard sections, Chart view and Chart type

- The Dashboard follows the seniors' reference (owner, 2 Dec 2026): a header card with the SBC and VCFO Suite logos, the title, the period, YTD and an **INR / USD** switch; five KPI tiles; then **Organisation**, **Client** and **Service line level** side by side. Each section has a **Chart view** menu (what is measured, four views each, twelve in all) and a **Chart type** menu (Donut, Bar or Line, only the types that suit the view: `chartKindsFor` in `src/lib/mis/views.ts`), plus **Expand**, which opens the section alone at `/app/<role>/mis/view?book=&month=&section=&view=` (`MisViewPage`) with the same two menus.
- Every figure, table and chart of every view comes from `src/lib/mis/section-views.ts` (`sectionModel`, `withChartKind`), which the page, the Expand page, the Excel and the PDF all render. Change a figure there, never in one output. A view changes the chart and the table, never the figures; every money table adds up to its total (tested on the reference's demo figures).
- Client EBITDA is client revenue − staff cost (owner's option B). Other direct costs and overheads sit in "Costs and overheads not charged to clients", so the column adds up to the firm's EBITDA. The owner may change this rule later: it lives in `clientEbitdaTable` alone.
- YTD (`src/lib/mis/ytd.ts`): April to the month; each month counts its published version, else its draft when a trial balance is applied (`priorMonthsOf` in `src/db/repositories/mis/dashboard.ts`); months with neither are named ("YTD excludes Jun-26"). The snapshot keeps each month's figures in `ytd.parts`, so a version can be shown in USD month by month; versions from before 2 Dec 2026 show a dash in the YTD columns.
- The viewer's choices are kept in localStorage: `vcfo.mis.views.v2`, `vcfo.mis.charts` and `vcfo.mis.currency` (`src/hooks/use-mis-views.ts`). The export gets them as `?views=…&charts=…&currency=USD` (`exportQuery`).
- Every amount is exact (`exact()` / `exactIn()` in `src/lib/mis/format.ts`). Chart colours follow the reference's order (green, blue, purple, pink, then amber and lime); an item's `tone` keeps its colour across views (`misColour`, `src/lib/mis/report/brand.ts`).

## US dollars

- `src/lib/mis/currency.ts` (`snapshotInUsd`) divides P&L, client and salary figures by the month's **average** INR-per-USD rate and Cash & Bank by the **month-end** rate (Ind AS 21, owner's choice); YTD adds each month at its own rate; last month's figures use last month's rates. Ratios do not change.
- Rates come from the firm's daily `fx_rates` (Receivables › FX: FBIL, the ECB fallback, or a manager's manual rate, which wins for its day): `src/db/repositories/mis/fx.ts`, route `GET /api/mis/books/:id/fx?month=`. A month with no rate stays in INR and the header says why; a YTD month with none is left out and named. Nothing is converted on the server's stored data: the page converts on read, and the export route converts the version it sends.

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

## The Excel report and the PDF

- Both follow the seniors' reference, not the app's design system (owner, 2 Dec 2026): navy section bands with an SBC orange accent, the logos, the five KPI tiles, the three sections side by side and the CFO notes strip. Colours: `src/lib/mis/report/brand.ts`.
- Excel (`src/lib/mis/report/workbook.ts`): the "MIS" sheet has a **Chart view** dropdown cell per section (B10, J10, R10). The four views' figures sit in hidden columns from Z; `CHOOSE(MATCH(dropdown, …), …)&""` switches the table, the chart data and the chart title (`titleRef`), so no macros are needed. The table cells are the app's text (₹ with Indian grouping); the "Organisation", "Clients" and "Service lines" sheets hold every view's table as numbers. The chart opens in the type chosen in the app; *Change Chart Type* in Excel does the rest. Notes under the tables are only on the section sheets (a row is shared by the three sections).
- `inject.ts` adds the native charts and the logos (PNG, `xl/media`) in one drawing per sheet; exceljs's own images would add a second drawing, which the injector refuses. `<drawing>` must sit after `pageSetup` and before the sheet's own `extLst`.
- LibreOffice keeps a chart title's cached text and, without `fullCalcOnLoad`, cached formula results; to test the dropdown, strip the cached `<v>` of formula cells and convert with `soffice --headless --convert-to pdf`.
- The PDF (`src/lib/mis/report/pdf.tsx`) is one A4 landscape page. Roboto is embedded from `public/fonts` (a Latin subset with ₹ and −, made from the Apache-2.0 Roboto), so ₹ prints; ▲ ▼ ▸ are not in it and are drawn or replaced. Logos are PNG data URIs (react-pdf does not draw WebP). A table keeps eight rows and adds the rest up as "Others (n)" (`capRows`).
- Download: **Export ▾** on the header (PDF, Excel, or both); the Expand page has PDF, Excel and Print. `GET /api/mis/books/:id/export?kind=report|pdf&version=<id>&views=…&charts=…&currency=USD`. Salary detail is added to the Excel only for the book's manager or an admin; the PDF never has it.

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
