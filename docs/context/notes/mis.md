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

## Uploads (the header's Upload data panel)

- **Upload data · N of 5 in** (`src/views/mis/uploads/UploadMenu.tsx`) opens a checklist panel with one row and one button per file, in the order to do them (owner, 3 Dec 2026, replacing the two-item dropdown), so someone who is not an accountant sees which file goes where and what is still missing. Each row (`FileRow.tsx`) has its number, title, what is in (the applied file's name in mono with a tick) and a status chip: Done, Needed or Waiting. The lines on what each file gives and where to get it were removed on 3 Dec 2026 (owner). The list and the status rules are pure, in `upload-files.ts` (`FILE_GROUPS`, `fileStates`), and the button counts the rows that are Done.
  - **Once per client: 1. MIS set-up workbook.** Done once the book has report heads. Its button reads the workbook through the same set-up import as the Dashboard's set-up card (`use-legacy-import.ts`), and only people who manage the book get the button.
  - **Every month, accounts: 2. Trial balance and 3. Client revenue.** Both post kind `accounts`; `stageAccountsUpload` (`src/db/repositories/mis/uploads.ts`) tries the file as a Tally Trial Balance (the month's figures), then as a sales file (a Tally Sales Register or a Zoho Books Sales by Customer export, for revenue by client); a zip, or two files, is sorted file by file. A Zoho Books trial balance is recognised (`src/lib/mis/tb/detect-zoho-tb.ts`) and refused with 400 `zoho_tb_not_supported` until its reader is written from a sample file; anything else is 400 `not_accounts_file`. Done once the month has an applied `tb` or `sales` upload. Client revenue also has **Sync from Zoho** (`ZohoSync.tsx`, see "Sync from Zoho" below); the trial balance's Sync from Zoho only says why it must be exported (`zoho_tb_not_available`) and calls nothing.
  - **Every month, entomo: 4. Pay register and 5. Timesheet.** Done once the month has an applied timesheet upload (its `stats.files` names the two files; the one named like a pay register is shown on row 4; an older single Cost-Centre TimeSheet Allocation sheet counts as both). The server reads the two together (kind `timesheet` with `file` and `file2`), so a file picked alone is held in the browser (the row says "Chosen · waiting for the timesheet", the other row "Now upload the timesheet"); when the other file is picked, both go up in one request, the pay register first. Closing the panel keeps the held file; changing the book or the month drops it. Both files can be picked at once from either row, a zip from either row goes straight up, and **Read it on its own** sends a held file alone (for the older single sheet).
  - Files, or one zip, dropped on the panel go up as `accounts`; the server sorts them, and two entomo files are read together as the month's timesheet.
  - **Files this month (N)** in the panel's footer opens the month's uploads in a dialog, where a staged file can be applied.
- After any upload or sync the panel closes and the staged uploads go to the Dashboard cards (`DataCards`) with Discard and Apply, as before.
- The entomo month as two files or a zip (owner, 3 Dec 2026). `src/lib/mis/timesheet/entomo-pair.ts` (`parseEntomoPair`, `detectEntomoFile`) joins the pay register (`parse-pay-register.ts`) and the day-by-day log (`parse-timesheet-log.ts`) into the same `TimesheetRow[]` the single allocation sheet gives, so matching, the split and the dashboard are unchanged. The Employees tab is chosen by name; the EOR tab is never read; the heading row is near row 10 and the tab claims about 16,000 columns, so scans stop at 200. The month comes from the date cells above the heading, then the file name. People join across the files by employee id (leading zeros ignored), then by name. Several timesheet logs are read as one.
- A zip from either import, or two accounts files picked together, is sorted file by file (`stageMonthFiles` in `uploads.ts`; the rules are the pure `src/lib/mis/uploads/sort-files.ts`): entomo files (`detectEntomoFile`) are staged together as the month's timesheet, every other file through `stageAccountsUpload`. The route answers with the first staged upload at the top level, the rest in `others` and the unusable files in `skipped`; the page keeps a list of staged uploads and shows a card for each, with Apply all. The older single-kind imports (`tb`, `sales`) still take exactly one file.
- The two entomo files are staged under the month the files are for (`readPair`: the pay register's dates, else the busiest month of the timesheet), not the month on screen; the card then offers to open that month. Only files that name no month use the month on screen.
- The upload route takes `file`, an optional `file2`, or one zip (`src/lib/mis/uploads/unzip.ts`: a workbook is a zip too, so a plain zip is one without `[Content_Types].xml`; at most 12 Excel files, 80 MB opened). The extra files are stored beside the first as `<uploadId>-2.xlsx` and so on, and `stats.files` names them.
- Editing after upload: `PATCH /api/mis/timesheet-rows/:id` (`src/db/repositories/mis/timesheet-edits.ts`) changes a stored row's type, gross and client hours in place and marks it `edited_at`; the draft is worked out on every read, so nothing else needs refreshing. A published version does not change until the month is published again. Anyone who may apply an upload may edit a row (the book's manager and editors, the MIS team, admins).
- The local upload needs MinIO running (`npm run infra:up`); without it the upload route answers 500.
- What the platforms give: Tally → Trial Balance (every ledger's month total: revenue, costs, EBITDA, PAT, cash) and Sales Register (sales per party → client revenue); Zoho Books → the same two reports (Trial Balance not read yet; Sales by Customer read); entomo → each person's gross pay and hours per client (staff cost by client and line).
- The file just uploaded, and the cards for anything new in it, show on the Dashboard (`DataCards`); `MisManager` holds the staged uploads per book as a list (one import can bring several), with the files that import could not use, and switches to the Dashboard when an import lands. A card leaves the list when it is applied or discarded; the files left out stay named above the cards until dismissed.
- Zoho timesheet uploads were removed on 2 Dec 2026 (timesheets come only from entomo). Uploads stored earlier with `stats.source = 'zoho'` still show "From Zoho" in Files this month. Sync from Zoho came back on 3 Dec 2026 for client revenue only.

## The three dashboard sections, Chart view and Chart type

- The MIS page follows the seniors' reference (owner, 2 Dec 2026): a header card (`src/views/mis/MisHeader.tsx`) with the SBC and VCFO Suite logos, the title, the client, the month ("1–31 Oct 2026 · ₹ exact") and the YTD strip ("YTD FY 2026-27 · N of M months in" over one pill per month, green when its figures are in, from `MisYtd.missing`; owner, 3 Dec 2026, replacing the period lines and the "YTD excludes …" sentence), holding the page's controls (client, month, Upload data, status, Export, Send email, team buttons) in the same card; then five KPI tiles; then **Organisation**, **Client** and **Service line level** side by side. Each section has a **Chart view** menu (what is measured, four views each, twelve in all) and a **Chart type** menu (Donut, Bar or Line, only the types that suit the view: `chartKindsFor` in `src/lib/mis/views.ts`), plus **Expand**, which opens the section alone at `/app/<role>/mis/view?book=&month=&section=&view=` (`MisViewPage`) with the same two menus.
- Every figure, table and chart of every view comes from `src/lib/mis/section-views.ts` (`sectionModel`, `withChartKind`), which the page, the Expand page, the Excel and the PDF all render. Change a figure there, never in one output. A view changes the chart and the table, never the figures; every money table adds up to its total (tested on the reference's demo figures).
- Client EBITDA is client revenue − staff cost (owner's option B). Other direct costs and overheads sit in "Costs and overheads not charged to clients", so the column adds up to the firm's EBITDA. The owner may change this rule later: it lives in `clientEbitdaTable` alone.
- YTD (`src/lib/mis/ytd.ts`): April to the month; each month counts its published version, else its draft when a trial balance is applied (`priorMonthsOf` in `src/db/repositories/mis/dashboard.ts`); months with neither are named ("YTD excludes Jun-26"). Versions from before 2 Dec 2026 show a dash in the YTD columns.
- The viewer's choices are kept in localStorage: `vcfo.mis.views.v2` and `vcfo.mis.charts` (`src/hooks/use-mis-views.ts`). The export gets them as `?views=…&charts=…` (`exportQuery`). Amounts are INR only: the INR / USD switch built on 2 Dec 2026 was removed the same day at the owner's request.
- Dashboard layout (owner, 3 Dec 2026). The MIS pages are not capped at 1480px (`wideMis` in `AppShell.tsx`). From 1280px the three sections take the grid's five row tracks as a subgrid (heading, chart, table title, table, note) and every short table is padded to the row count of the longest one with `padToTotals` (`section-views.ts`, the Excel's and the PDF's rule; the dashboard also moves a subtotal right above the total), so the totals sit on one line; the padding rows show only at `xl`. At `xl` each row is one line (a long label is cut short with the full label on hover) and headings are two lines high, so equal row counts give equal heights. The note under a table shows its first sentence and a More button. View, Type and Expand sit on one row with small labels inside the boxes. Donut rings label only slices of 5% or more (`ringLabel` on `DashDonutChart`); the legend keeps every item, shares to one decimal.
- Every amount is exact (`exact()` / `exactIn()` in `src/lib/mis/format.ts`). Chart colours follow the reference's order (green, blue, purple, pink, then amber and lime); an item's `tone` keeps its colour across views (`misColour`, `src/lib/mis/report/brand.ts`).

## Client revenue (the sales file)

- The **Client revenue** row of the Upload data checklist takes a Tally Sales Register, a Zoho Books Sales by Customer export or the Zoho cost-centre P&L zip, or **Sync from Zoho** (invoices). Uploaded files go to `parseClientRevenue` (`src/lib/mis/sales/parse-client-revenue.ts`), which tells them apart by the header row ("Voucher No." is Tally, "Customer Name" is Zoho). Upload kind is `sales`; a CSV is accepted for Zoho.
- Tally revenue is the register's **Value** column (before GST), read by the receivables parser (`valueInr`); without a Value column it falls back to Gross Total and warns. Zoho revenue is **Sales** (without tax), else Sub Total, Item Total, Amount or Total; Sales With Tax only as a last resort, with a warning.
- Revenue per client is kept in the upload's `stats.parties` (jsonb), so this needed no migration. `mergeClients` (`src/lib/mis/clients.ts`) joins parties to the timesheet's clients on a key with company suffixes removed; a short name joins a longer one only when exactly one party fits it, else the two stay apart. A client on one side only keeps its row.
- Without a sales file the section is titled **Client level cost** and shows hours and staff cost. A Zoho Books live sync can replace the upload once Connect Zoho is set up.

## Service lines and new people

- Summit's four lines (called SBC's lines until 10 Dec 2026; the button was renamed) are **Business Support Services (BSS), Talent Acquisition (TA), Real Estate (RE) and Consulting**, with **Corporate** as the overhead pool (`src/lib/mis/service-lines.ts`). A new book starts with them. For an older book, **Use Summit's four lines** in the Service lines dialog renames matching lines, adds the missing ones and marks any other revenue line (such as Advisory) to be retired; the manager sees it before Save and can press Keep. A retired line (`active: false`) keeps its past months and leaves the pickers.
- Every "service line" picker lists the revenue lines first and the overhead pools in their own group (`LineOptions`).

- Full names are set once in the **Service lines** dialog on the Employees tab (managers); codes of saved lines cannot be changed, because lines are saved by code.
- The **Service line needed** card lists every active person with no line, with a guess from the sheet's category; Save all writes each line from the month on screen.

## Share link for seniors

- **Share link** on the MIS header (`src/views/mis/ShareLinkButton.tsx`) makes a read-only link to the month's exported MIS: `/mis/s/<token>` (owner, 2 Dec 2026: anyone with the link; one link per month; view and download only; the user passes it on to their seniors). It is off until the month is published.
- The share page forces the light theme on its root (`data-theme="light"`), and its three sections use CSS subgrid so their parts line up. The page (`app/mis/s/[token]/page.tsx`, `src/views/mis/shared/SharedMisView.tsx`) is laid out as the PDF (owner, 2 Dec 2026), in the report's colours, not the app's design system: header, KPI tiles with orange icons, the three sections always side by side under navy bands (a narrow screen scrolls sideways), each with Chart view and Chart type (kept in the visitor's own browser), its chart above its full table, and the CFO notes strip, with Download PDF and Excel drawn in the visitor's choices (`GET /api/public/mis/:token/export`). Never per-person pay. `/mis` is not in the proxy matcher, so it needs no sign-in.
- Links live in `mis_share_links` (migration `0078_mis_share_links`, additive) with each opening in `mis_share_views`; `src/db/repositories/mis/share.ts`. Anyone who can open the book may make, renew (the old link stops) or stop the link; a link lasts 90 days and always shows the month's latest published version.

## The Excel report and the PDF

- Both follow the seniors' reference, not the app's design system (owner, 2 Dec 2026): navy section bands with an SBC orange accent, the logos, the five KPI tiles, the three sections side by side and the CFO notes strip. Colours: `src/lib/mis/report/brand.ts`.
- Excel (`src/lib/mis/report/workbook.ts`): the "MIS" sheet has a **Chart view** dropdown cell per section (D12, R12, AD12). The four views' figures sit in hidden columns from Z; `CHOOSE(MATCH(dropdown, …), …)&""` switches the table, the chart data and the chart title (`titleRef`), so no macros are needed. The table cells are the app's text (₹ with Indian grouping); the "Organisation", "Clients" and "Service lines" sheets hold every view's table as numbers. Each chart sits in a **chart card** (owner, 3 Dec 2026, option 14A): a title bar (fill `EEF1F6`, thin line) holding the chart's title on the left and, on the right, "▸ Change chart" beside the **Chart type** picker, drawn as a button (white, medium `625BFF` outline, bold brand text, "Donut ▾" from the number format `@" ▾"`, so the value stays the type); the chart opens in the type chosen in the app. On the MIS sheet the card bar is row 13, under the Chart view row, and the card's top edge is left to the bar's fill so the Chart view box keeps its bottom line. Notes under the tables are only on the section sheets (a row is shared by the three sections).
- `inject.ts` adds the native charts and the logos (PNG, `xl/media`) in one drawing per sheet; exceljs's own images would add a second drawing, which the injector refuses. `<drawing>` must sit after `pageSetup` and before the sheet's own `extLst`.
- LibreOffice keeps a chart title's cached text and, without `fullCalcOnLoad`, cached formula results; to test the dropdown, strip the cached `<v>` of formula cells and convert with `soffice --headless --convert-to pdf`. A self-closing `<dataValidation …/>` (the input messages) sits among the list ones, so a script that edits the pickers must not match `<dataValidation>…</dataValidation>` across them.
- Conditional formats in LibreOffice: only the first rule that holds applies, and a rule whose style has any border replaces all four of the cell's own lines (exceljs writes the missing sides as empty `<right/>` etc., which mean "none"). So the MIS sheet's table rules come in pairs (with and without the column's left divider), each bordered rule also carries the row's bottom line, and the table's last column has its own conditional format that also carries the right edge.
- The PDF (`src/lib/mis/report/pdf.tsx`) is one A4 landscape page. Roboto is embedded from `public/fonts` (a Latin subset with ₹ and −, made from the Apache-2.0 Roboto), so ₹ prints; ▲ ▼ ▸ are not in it and are drawn or replaced. Logos are PNG data URIs (react-pdf does not draw WebP). A table keeps eight rows and adds the rest up as "Others (n)" (`capRows`).
- The PDF is always four A4 landscape pages (owner, 3 Dec 2026): page 1 the dashboard, then one page per section with its four views in a 2 × 2 grid, and each section fits on its one page. Every part has a fixed height worked out before drawing (`sectionPagePlan`, `summaryPlan`): a table keeps the body rows that fit and adds the rest up as "Others (n)" (a percentage column shows a dash there), a donut legend keeps the rows that fit beside the ring (`donutPlan`, the rest one grey "Others (n)" slice), and a bar chart keeps the bars that fit (money bars add the rest up; margin bars say "+n more in the table"). Tables side by side (page 1's three, and each row of two on a section page) are padded with blank ruled rows by `padToTotals` in `section-views.ts`, the rule the Excel MIS sheet's `paddedLines` uses, and share one head height, so their totals sit on one line. Page 1 shows a table's dashboard columns (`compactCols`) only when every column cannot fit its column; section pages keep every column and shrink the font instead. A note under a table is its first sentence only (6pt, at most two lines); the YTD line is said once in each page's header, and the full method once in "How figures are worked out" on the last page (`methodNotes`), beside the only "Prepared with" line. A donut slice of 5% of the ring or more carries its figure on the ring; a smaller one has none and its exact share stays in the legend (owner's option A, `RING_LABEL_MIN`).
- Formulas and hover notes in the Excel (owner, 2 Dec 2026). A table cell in `section-views.ts` may carry `calc` (arithmetic over `{i:N}`, `{c:M}`, `{sum}`, `{plain}`; grammar in `src/lib/mis/report/calc.ts`) and `how` (the same in words). `writeTable` writes `calc` as the cell's formula only when `resolveCalc` reproduces the figure to the paisa, so a sheet never disagrees with the dashboard, and writes `how` as the cell's **input message** (owner, 3 Dec 2026, option 15A: no cell notes, so no red corners or yellow boxes; the file has no `comments*.xml` or VML part). `explain` in `workbook.ts` writes a data validation of type "any" with `showInputMessage`: the title is "column · row" (such as "Nov-26 · EBITDA"), the message the sentence and, when the cell holds a formula and it fits, "= formula" on its own line. Excel refuses a title over 32 characters and a message over 255 (the file would need repair), so both are cut to fit. exceljs writes a newline inside an attribute raw, which a reader turns into a space, so `keepPromptBreaks` in `inject.ts` writes it as `&#10;`. A new view must set `how` on every figure; `section-views.test.ts` fails otherwise. A `calc` may carry literal figures (written with `num`) where the parts are not in the table, such as EBITDA and PAT in Monthly vs YTD. A margin donut is `{ kind: 'donut', format: 'pct' }`: each place that draws it shows each margin and the firm margin, not shares. The MIS sheet's tables are `CHOOSE` text and cannot hold these formulas; only its KPI tiles have input messages. The Chart view and Chart type cells keep their own list validation (a cell has one validation), with their own prompts.
- Switchable charts (owner, 3 Dec 2026). `switchCharts` (`src/lib/mis/report/charts.ts`) returns six chart layers (Donut, Pie, Bar, Column, Line, Area) for one chart; every layer is transparent, has no title or legend and a deleted value axis, and draws nothing where its cells are #N/A. `writeSwitchHelpers` (`src/lib/mis/report/switch.ts`) writes the hidden helper cells per type, `IF(<type cell>="Line", v, NA())`, with optional `roundSource` (other figures for Donut and Pie) and `barSource` (other figures for Bar and Column); `typeDropdown` makes the "Chart type" picker and `cardBar` (`workbook.ts`) the card's title bar around it. On the section sheets each view has one stack; on the MIS sheet each view of each card has its own stack, gated by the Chart view dropdown. Data labels take each helper cell's own number format (`labelsFromCells`), because a single conditional Indian format drops the minus sign in LibreOffice. LibreOffice draws an all-#N/A line as zeros when blanks are "gap", so line-bearing layers use "span". Donut and Pie labels (owner, 3 Dec 2026, option 1A): a slice under 5% of the slices drawn has its label deleted per point (`c:dLbl` with `c:delete val="1"`, `smallSlices` and `MIN_LABEL_SHARE` in `charts.ts`), worked out from the figures when the file is written (`sliceValues`), in every layer whatever type is picked; its share stays in the cell legend. LibreOffice honours a deleted point label (checked by rendering), and it is the form Excel itself writes when one label is deleted; a figure typed into the sheet later does not move the cut.
- A table's formulas must not form a circle: `withoutCycles` in `section-views.ts` drops the formula of a rest row ("total less the rows above") in a column whose total is a `{sum}`; a test walks every view's formula graph.
- The MIS sheet's three tables all have the same number of rows (the longest view of any section); each view's trailing total rows move to the last row and blank ruled rows fill the gap above them (`paddedLines`), so the totals line up across the page and nothing follows them. Table cells shrink to fit. A donut there has no chart legend: its legend is cell formulas over the switched labels and values in the card's fifth to seventh columns, so a view with fewer slices than the longest view shows no blank entries (owner, 3 Dec 2026).
- Section sheet layout (owner, 3 Dec 2026, option 13A): every view's table on the left and its chart card on the right. Every table on a sheet is as wide as its widest view (Organisation five columns, Clients and Service lines seven): `writeTable(…, width)` merges a narrower table's first column across the spare columns and keeps its figures at the right edge, so formulas and figures sit further right than the table's own column index (`at(i)`). A narrow gap column follows, then the card's five columns (`SHEET_CARD`): the ring in the first three, the cell legend's names in the fourth and its figures in the fifth, which is also the picker's column. The card's title bar is on the view's heading row and the chart starts on the row below, the table's head row; every chart on the sheet starts in the same column. The Organisation sheet's order is `SHEET_ORDER` (Monthly vs YTD first). A card is as tall as its table, at least `SHEET_CHART_ROWS` (10) rows, with one empty row before the next table. The MIS sheet keeps its one-page reference layout (chart above table in each of the three cards); there is no room for table and chart side by side in a third of an A4 page.
- Tables (owner, 3 Dec 2026, option 16A): light bands (`F6F8FB` on every other row) and thin `E6EAF0` lines between rows and columns; the head stays navy, a total row soft orange under a dark navy rule. On the MIS sheet the bands and row lines are cell styles and the column dividers a conditional format that reads the view's head row (`LEN(head)>0`), so a three-column view spread over seven columns shows no empty boxes, and the dividers follow the Chart view.
- Download: **Export ▾** on the header (PDF, Excel, or both); the Expand page has PDF, Excel and Print. `GET /api/mis/books/:id/export?kind=report|pdf&version=<id>&views=…&charts=…`. Salary detail is added to the Excel only for the book's manager or an admin; the PDF never has it.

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

## The monthly email (design B "Navy hero" and Edit email, owner 10 Dec 2026)

- The owner chose design B from four mockups (A letterhead, B navy hero, C statement, D minimal letter). `src/lib/mis/email.ts` now draws its own document instead of the shared SBC letterhead: a navy header (`navy-fill`) with the white VCFO Suite logo, a month pill, the client's name and the headline sentence; the tiles sit across the edge of the header (a CSS gradient; clients without gradients show them just under it); the body is white; the footer is navy. `color-scheme: light only` stops mail apps from inverting the navy.
- The logo is `public/vcfo-logo-email-dark.png` (450×138, shown at 150×46), made from `public/client-portal/vcfo-logo-on-dark.webp`, because Outlook does not show WebP. It is the only image in the email.
- **Edit email** (Send dialog, second tab; `src/views/mis/send/EditEmailPanel.tsx`, rules in `src/lib/mis/email-template.ts`): greeting, sign-off, one to four figures from Revenue, EBITDA, EBITDA margin, PAT and Cash and bank (the margin changes in points), switches for the change on last month, the headline sentence and the client health line (`clientHealth` in `section-views.ts`, left out without a sales file), and the "needs decision" notes to send (up to five), each with its own wording for this email. Amounts can never be typed.
- **Save these email choices** (ticked by default) stores the text, figures and switches in `MisSettings.emailTemplate` when they differ from what is saved. The message and the decision notes belong to one month and are never saved. The template comes back with `GET …/sends` (`template`). Whoever may send (the manager, the MIS team, firm-wide admins) may edit and save.
- Summit keeps seven revenue lines on purpose (owner, 10 Dec 2026): its four (BSS, TA, RE, Consulting) plus Workspace, Markup on Wages and Other Services. Do not press **Use Summit's four lines** on that book, or press Keep for those three.

## The monthly email (design A "Headline card", owner 3 Dec 2026; replaced by design B on 10 Dec 2026)

- The email is built in `src/lib/mis/email.ts` (`buildMisEmail`) inside the app's shared email shell
  (`renderEmailDocument` with the SBC letterhead, `src/lib/email/email-layout.ts`), so it has the Spectrum
  colours, the light and dark logo and the dark-mode rules of every other app email. From the top: the SBC
  logo, the title "<Month Year> MIS · <client>" (`misEmailTitle`), one muted headline sentence
  (`misHeadline`), the sender's message when they typed one, three tiles (Revenue, EBITDA, PAT from
  `snapshot.kpis`, exact with `exact()`, negatives in the danger red), "Needs your decision" with at most
  two notes flagged `needs_decision` (`MIS_EMAIL_MAX_DECISIONS`; any more are counted in one muted line
  and left to the full MIS), the buttons "Open the full MIS" (the share page), "PDF" and "Excel" (the public
  exports), and the footer "Sent by the MIS team via VCFO Suite. Figures are exact and match the attached
  files." (it says "the PDF and Excel downloads" when neither file is ticked). There is no greeting and no
  sign-off; the subject is unchanged (`misEmailSubject`).
- The decision blocks have a red left edge. The Spectrum rule R-02 says no coloured left border; the owner
  chose this design over it for the MIS email only.
- The tiles sit in one table row and stand one under the other below 520px. The shell takes that rule
  through its optional `headCss`; Outlook on Windows keeps the row.
- The other CFO notes are not in the email any more; they are in the full MIS and the PDF.
- The plain-text part has the same order and figures: title, headline, message, "Revenue: …", "EBITDA: …",
  "PAT: …", the decisions, the three links, the footer.
- There is no picture in the body (until 3 Dec 2026 page 1 of the PDF went inline as `cid:mis-dashboard`).
  `src/lib/mis/report/page-image.ts` is gone with it. `@napi-rs/canvas` and `unpdf` stay: Ask's PDF readers use them.
- The preview (`POST /api/mis/books/:id/send/preview { versionId, message?, views?, charts?, attached? }`)
  answers `{ subject, html }` and draws nothing, so it is quick; `attached` is whether a file is ticked.
- The buttons need the month's share link. The send route reuses the live one or makes one
  (`getShareLink`, `createShareLink`); the preview never makes one. Links are built on `siteUrl()`
  (`SITE_URL`), and the PDF and Excel buttons point at the public export of that link in the sender's views.
- The logo is read from the app's public address (`/sbc-logo-light.png`, `/sbc-logo-dark.png`), so a mail
  app that blocks pictures shows "SBC".
- The send takes `views`, `charts`, `attachPdf` and `attachExcel`. The PDF is drawn only when it is
  attached; a PDF that cannot be drawn fails the send. All the slow work (PDF, Excel, Graph) runs after the 202.

## Zoho Books P&L by cost centre (client revenue)

- Zoho Books exports "Profit and Loss" one file per cost centre (one per client), usually zipped: "Profit and Loss - <client> - Oct 2026.xlsx". `readCostCentrePl` (`src/lib/mis/sales/parse-cost-centre-pl.ts`) reads the cost centre from the title cell ("Cost Centre: <name>"), the month from "From dd/MM/yyyy To dd/MM/yyyy", and adds up the account rows per section. **The "Total for …" rows come out of the export as 0**, so they are never read.
- `stageCostCentreSales` stages a month's files as ONE `sales` upload: parties are cost centres with Operating Income, `partyCosts` keeps each centre's own costs (for client EBITDA later), a centre with costs only (the firm-wide one) is named in a warning, and the files are stored together as one zip. It runs from both imports, for one file or a zip.
- A zip may hold up to 80 Excel files (`MAX_ZIP_FILES`); more is `zip_too_many_files`. The old limit of 12 refused a 29-file month with the misleading "Pick one zip, or the files themselves, up to two".
- **The file's own month wins over the month on screen**: the pay register's month (dates above the heading, then the file name), a sales file's period, a cost-centre P&L's period. The month on screen is only a fallback. Before 2 Dec 2026 October files uploaded under November went in as November and lost every timesheet hour.
- Cost-centre names and entomo client columns are spelt differently for some clients (one entomo client may be two Zoho cost centres). `mergeClients` joins exact and unambiguous prefix matches only; the rest show as revenue-only or cost-only rows until a mapping exists.

## Sync from Zoho (client revenue)

- A book names its client's Zoho Books organisation in `settings.zohoBooks` (`{ orgId, name }`, no migration). The organisation must be one of the firm connection's discovered Books organisations (`listFirmOrgs`, app `books`); whoever manages the book chooses it (`PUT /api/mis/books/:id/zoho { orgId | null }`), and anyone who may edit the book reads the state (`GET`) and presses Sync. Repository `src/db/repositories/mis/zoho.ts`; hooks `src/hooks/use-mis-zoho.ts` (`useMisZoho`, `useMisZohoSync`).
- `POST /api/mis/books/:id/months/:month/zoho-sync { what: 'sales' }` reads the month's invoices (first to last day) with `listInvoices` and stages them as the month's `sales` upload through `stageSalesParties` (the helper the sales and cost-centre imports use too). It waits for Apply like an uploaded file. The stored "file" is a JSON summary (`.json`): customer, revenue, invoice count. Stats: `source` and `revenueSource` `zoho`, `rows` = invoices counted.
- The pure rules are in `src/lib/mis/sales/zoho-invoices.ts`: draft, void, pending-approval and rejected invoices are left out; the amount is `bcy_sub_total`, else `sub_total`, else `bcy_total`, else `total` (with a warning that GST is included); a foreign-currency amount is multiplied by `exchange_rate`; customers are grouped by name, ignoring case and spacing. Credit notes are not read.
- **Not yet checked against a live Zoho organisation.** Zoho's documented list-invoices example has `total`, `exchange_rate`, `currency_code` and `status`, but not `sub_total`; if the list never sends it, every synced month carries the GST warning, and the fix is to read the before-tax amount another way (one detail call per invoice costs a call each against the 100-a-minute limit).
- Refusals: 409 `zoho_not_connected` (keys not set or no firm connection), `zoho_org_not_chosen`, `zoho_reconnect` (Zoho refused the saved sign-in); 400 `no_rows` (no invoice to count), `unknown_zoho_org`; 502 `zoho_read_failed` (anything else, such as the rate limit). `what: 'tb'` is always 409 `zoho_tb_not_available`: Zoho Books documents no trial balance API, so the trial balance stays an Excel import.
- The sync runs inside the request (a month is a few list pages). If months grow past a few hundred invoices, move it to an Inngest job as the receivables sync does.
## EOR staff and other overheads at client level (owner, 3 Dec 2026; not yet committed)

- **EOR staff.** The pay register's "EOR" tab is added up per client from its "Cost Center" column (`readEor` in `src/lib/mis/timesheet/parse-pay-register.ts`); people are not read one by one, so they need no employee master. The totals are kept in the timesheet upload's `stats.eor` (no migration) and `addEorCosts` (`src/lib/mis/customers.ts`) adds each client's EOR pay, in full and with no hours, to that client's staff cost. `SalarySummary.eor` carries the EOR total; `gross` and `employees` stay the Employees and Consultants tabs' figures. A month uploaded before this change has no `stats.eor`: upload the pay register and timesheet again.
- **Salary check.** entomo gross now includes the EOR pay, because the salary ledgers pay EOR staff too. The check passes when the ledgers match all pay, or all pay without the consultants (consultants booked in Consultancy Charges).
- **Other overheads.** In EBITDA by Client and Client Profitability %, every cost that is not a client's own staff cost is "Other overheads": not related to any specific client, and allocated over the clients in proportion to revenue (a client's share = total other overheads × its revenue ÷ total client revenue). This replaces option B's single "Costs and overheads not charged to clients" row; the rule lives in `otherOverheads` and `clientEbitdaTable` in `src/lib/mis/section-views.ts`, and the note under both tables says it in words. Client EBITDA = revenue − staff cost − its share; the column still adds up to the firm's EBITDA. When no client has revenue the pool keeps its own row.
- **Zoho Books trial balance** (owner, 3 Dec 2026; not yet committed). `src/lib/mis/tb/parse-zoho-tb.ts` reads Zoho's Trial Balance export (title "… From dd/mm/yyyy To dd/mm/yyyy", headings Account | Account Code | Net Debit | Net Credit, groups Assets … Expense, "Total for …" rows). `stageTbUpload` tries Tally first, then Zoho; the upload's `stats.source` is `zoho`. Group and "Total for" rows are skipped; a parent account keeps its own amount. The figures are the period's net movement (HSBC BANK shows a net credit), so month amount = Net Debit − Net Credit and the closing is taken as that movement: Cash & Bank then shows the month's movement, and the upload carries that warning. Checked on the firm's real October 2026 file: 85 accounts, Debit = Credit = 15,29,69,241.09 as Zoho prints it. `looksLikeZohoTrialBalance` now loads the workbook through a Buffer (it always answered false before) and only names a Zoho file this reader could not read.

## Demo books and the trial look (3 Dec 2026)

- The demo books were removed on 7 Dec 2026 after the owner's meeting and restored on 14 Dec 2026
  (owner's request), with the same code as before.
- Firm-wide admins can load and remove the demo books from the MIS page ("Load demo books" /
  "Remove demo books", `app/api/mis/demo-books`), one book per request (about 8 s each locally), so
  the demo can be shown on the live site without database access. The builder is
  `src/lib/mis/demo-books.ts` and `src/db/repositories/mis/demo-books.ts`; the script below calls the same code.
- `scripts/seed-mis-demo-books.ts` creates three demo books with invented figures (Demo Northwind
  Advisory, Demo Bluewave Technologies, Demo Crestline Logistics), April to November 2026, through the
  same stage, apply and publish code the app uses. Run it with
  `node --conditions=react-server --import tsx scripts/seed-mis-demo-books.ts`; add `--remove` to delete
  the three books again (by name; no other book is touched). The logins come from `DEMO_ADMIN_EMAIL`,
  `DEMO_MANAGER_EMAIL` and `DEMO_LEAD_EMAIL` (defaults: the `@vcfo.local` seed users).
- `settings.dashboardStyle` is absent or 'sbc' for the branded look (icon KPI tiles, navy banners, SBC chart
  palette, CFO notes strip; in the PDF: donuts only, packed legends, equal columns, calmer colours, firmer
  boxes, tables as wide as their content, a two-view section stacked at full width); 'standard' keeps the
  older look. `sbcLook` in `src/lib/mis/model.ts` decides.
- `FIRM_HIDDEN_VIEWS` in `src/lib/mis/views.ts` hides Cost Structure and Profit Contribution for every
  book (owner, 10 Dec 2026). The Organisation level shows only P&L Composition (the default) and
  Monthly vs YTD, in the menu, the PDF, the Excel and the email. A saved or linked choice of a hidden
  view falls back to P&L Composition. The browser key moved to `vcfo.mis.views.v4`.
- `settings.hiddenViews` hides more views for one book, on top of that list. No book sets it now.
  Both settings are copied onto the snapshot.
- The PDF passes the calm look down as a prop, not React context: Next.js loads `pdf.tsx` as server
  code, and `createContext` there breaks the build for every page.

## Month close and late entries (7 Dec 2026)

- `reportState` is draft / open / closed from `closesAt` (11:59 pm IST on the 5th of the next month).
  There is no timer: `ensureClosed` freezes a month on first use after the close (opening the month or
  the next one, applying or discarding an upload, any export). Uploads find the month from the storage
  key so months before the rule cost no extra query.
- `resolveReport` is the one place the exports pick a snapshot: a month under the rule always gives
  `systemMonthReport`, even when an old link asks for a version id.
- Late entries are `diffLate(closed + approved, live)`; a change under ₹0.50 is rounding. An approved
  item stores its amount at the time of the request, so a later change shows again as a new late entry.
- `applyLate` rebuilds the statement from head totals (`statementFromHeads`), reads the overhead split
  back from the closed lines, and moves the YTD by the same change.
- View tests that read the older look set `dashboardStyle: 'standard'` on their fixture.
- On this Windows machine about 18 view tests fail before and after this change (`localStorage` is
  undefined under jsdom here); compare against a stash before blaming a change.

## Performance bands (10 Dec 2026)

- The owner asked for Good, Average and Bad colours instead of one colour per client, because a donut
  of 20 clients in 10 colours cannot be read. The rule, the colours and the labels live in
  `src/lib/mis/bands.ts`; `section-views.ts` marks each chart item and table row with its `band`, and
  the dashboard, the PDF and the Excel only read that mark.
- A client or service line is Good at or above its group's average EBITDA margin this month, Average
  from half the average up to it, and Bad below half, at a loss, or with cost and no revenue. The
  group is the clients (after their share of other overheads) or the service lines (before the
  unallocated corporate overhead), so each is judged against itself, not against the firm's EBITDA %.
  When the group makes a loss, Good is any profit and Average a loss smaller than the group's.
- Colours: Good is the banner navy `#0B2A5B`, Average the banner orange `#F58220`, Bad the report red
  `#C0182F`, and rows with no margin of their own (Unallocated, other overheads, the middle group) grey.
- Client level: EBITDA by Client and Profitability % are bars, best first, with the top 5 and bottom
  5 clients and the rest as one grey bar; losses go left of a zero line, and margin bars carry a
  dashed line at the average. Every table keeps every client, with a band dot before its name.
- Service line level: the EBITDA and Profitability % bars take each line's band colour.
- Bands colour bars and table dots only. Donuts follow the donut rules below (owner, 10 Dec 2026,
  after the band donuts were tried on the Summit book), and the band key sits under bars only.

## Donut rules (10 Dec 2026)

- The owner found the band donuts hard to use: Cost by Client showed only "Good · 9 clients" and
  "Bad · 16 clients", and the Profitability % donuts drew one slice per margin, which do not add up to
  a whole. The rule now: **a slice is always a share of one whole, and a donut has at most 7 slices.**
- Amount views (Revenue, Cost and EBITDA by client; Revenue and Cost by service line):
  `shareSlices` in `section-views.ts` keeps the 6 biggest items by name (`DONUT_NAMED`), biggest
  first, in the palette, and adds the rest up as one grey "Others (n)" slice whose legend line names
  them. A single item left over keeps its name, in grey. EBITDA's losses are not slices; they follow
  the slices and the donut lists them under the ring. Summit's seven service lines show six in colour
  and the seventh in grey.
- Percentage views (Client Profitability %, Service line Profitability %): `rangeSlices` groups the
  clients or lines into fixed 10-point margin ranges (`MARGIN_RANGES` in `bands.ts`: 50% and above,
  40–50%, 30–40%, 20–30%, 0–20%, Loss). A slice is the number in its range ("40% – 50% · 6
  clients"), the ring shows the count, the legend the share, and the centre the firm's margin
  (`centreFormat: 'pct'`). Empty ranges have no slice. A service line with revenue but no cost is
  "No cost allocated" in grey, not 100%.
- Range colours (owner chose fixed ranges over Good/Average/Bad): one navy hue from `0B2A5B` (50%+)
  down to `C9D6EA` (0–20%), and the report red for a loss. They are extra keys of `Band` so the three
  renderers colour them like a band; they never mark a table row.
- Colour rule, confirmed by the owner (10 Dec 2026, "keep it as it is"): different colours when the
  slices are different things (clients, lines); one hue in shades when the slices have an order
  (margin ranges, darker = better), with red for a loss.

## Donut pop-up (10 Dec 2026)

- The owner asked that a click on a slice opens a pop-up, so the dashboard stays short. On the
  dashboard, Expand and the share page, every slice and every legend row of a donut opens
  `SliceDialog` (`src/views/mis/dashboard/`), built on the shared `Modal`. Legend rows are buttons
  with a ›, so the keyboard reaches them; the ring itself is mouse only.
- The pop-up shows the section table's own rows (`detailsOf(model)` in `slice-details.ts`, every
  column, also those the dashboard's short table drops). One client or line: its row as a list.
  A group ("Others (n)", a margin range, the loss-makers): a table, with a total row that adds the
  money and hours columns and leaves % columns blank. A group always shows a table, so a range of
  one still names its row.
- The legend stays short: "Others (n)" says "See n clients" in place of the names; a margin range
  has no second line, since its label holds the count. Two or more items below zero (EBITDA losses)
  are one red "Loss-making (n)" row with their total, not a list under the ring.
- Ring figures show only where they fit inside their slice (`ringTextFits` in
  `src/components/charts/chart-math.ts`: the level text's box against the slice's arc and the
  ring's thickness). The old 5% floor is gone; on the 152px dashboard ring a 5% slice is now empty,
  a 7% slice keeps its figure. The owner: "keep the percentages if there is enough space, or else
  keep that part empty".
- The PDF and the Excel are unchanged: they cannot open a pop-up, so they keep the legend notes.
- A view whose Donut is not its own chart turned round carries it in `SectionModel.donut` (EBITDA's
  share of the profit, the margin ranges); `withChartKind` draws it when Donut is picked. The Excel
  MIS sheet and section sheets feed it to their Donut and Pie layers as `uses` / `slices`, so a range
  donut's slices are labelled with shares there (the counts are in the legend names).
- The Organisation level has no bands: a cost head has no margin of its own.
- Without a sales file there is no margin, so the client views keep the old palette.
