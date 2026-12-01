# MIS · build plan (frozen spec, approved 30 Nov 2026)

## Context

SBC prepares a monthly MIS for clients by hand. The pilot client's MIS is the first one to move into VCFO.
- **The P&L:** staff paste a Tally trial balance into the client's MIS workbook (`<client>_MIS_<month>.xlsx`), map ledgers to report heads and service lines, and read service-line EBITDA off the summary.
- **The salary split:** the entomo (HRAPP) "Cost-Centre TimeSheet Allocation" export arrives each month with names, gross pay, hours and one column of hours per client. Staff then add Employee ID, service line and sub-line by hand from a "Sevice Line Alloc" sheet, and compute cost per hour and cost per client with formulas.

The owner wants this inside VCFO as **one page that works like the Receivables manager page**:
- **Uploads:** upload the Tally TB and the entomo report as downloaded.
- **Employee master:** employees and their department / service line are entered once, not every month.
- **Dashboard:** one dashboard with charts.
- **CFO notes:** AI-generated, with a Generate button; staff review them.
- **Publish and send:** publish a version, and email it to people picked in To / Cc from the user's Outlook.

The entomo/HRAPP API exists but only takes a person's hourly login token. Manual upload is the route for now. An official API key would replace only the upload step later.

**Outcome:**
- The pilot client's April-26 numbers are reproduced to the rupee: every figure in its workbook's Management Summary (revenue, EBITDA, PAT, cash, each service line).
- The entomo April sheet is reproduced cell for cell.
- The MIS email goes out from VCFO.

Out of scope for this build: the client-portal cockpit, Tally T1 / Zoho pulls, cash-flow statement, group / multi-currency, and the HRAPP API. Each of these stays a later phase.

---

## Shape of the page (from the agreed wireframes)

```
/app/{super|admin|manager|lead}/mis   one view: src/views/mis/MisManager.tsx
 header : book picker · month picker · status (Draft n / Published vN)
          [Update] [Send email] [Excel v]
 tabs   : Dashboard | Salaries | Employees | Uploads | Versions | Sent
```
Tabs are switched by `?tab=`, books by `?book=`, and months by `?month=`. This copies `ReceivablesManager.tsx`, which uses `useSearchParams` plus `router.replace`.

---

## 1 · Data model: `src/db/schema-mis.ts`, migration `0075_mis` (additive)

Conventions:
- Ids are `uuid().defaultRandom()`.
- Timestamps are `timestamptz` and default to now.
- Money columns are `numeric(14,2)`. Hours are `numeric(8,2)`.
- Export the schema from the bottom of `src/db/schema.ts`.
- Generate the migration with `npm run db:generate -- --name mis`.

| Table | Purpose | Key columns |
|---|---|---|
| `mis_books` | One MIS per client org, like `receivable_sheets` | `org_name`, `engagement_id` (nullable), `manager_user_id`, `currency`, `first_month`, `settings` jsonb (targets, default OH %) |
| `mis_book_editors` | Leads who may edit, like `receivable_sheet_editors` | `book_id`, `user_id` |
| `mis_service_lines` | TA, BSS, Workspace … Corporate | `book_id`, `code`, `name`, `kind` (`line` or `overhead_pool`), `sort`, `active` |
| `mis_report_heads` | Heads from the client's mapping sheet | `book_id`, `name`, `type` (`revenue`, `direct`, `overhead`, `other_income`, `depreciation`, `interest`, `tax`, `cash`, `not_in_mis`), `service_line_id`, `sort` |
| `mis_ledger_map` | Ledger → head, remembered across months | `book_id`, `ledger_key` (lowercase, unique per book), `ledger_name`, `report_head_id` |
| `mis_months` | One row per book × month | `book_id`, `month` (date), `published_version_id`, unique (`book`, `month`) |
| `mis_uploads` | Every file as uploaded | `book_id`, `month_id`, `kind` (`tb` or `timesheet`), `file_name`, `storage_key` (S3), `sheet_name`, `stats` jsonb, `status` (`staged`, `applied`, `discarded`), `uploaded_by` |
| `mis_tb_lines` | Parsed TB rows | `upload_id`, `ledger`, `opening`, `debit`, `credit`, `closing` |
| `mis_employees` | The master that replaces "Sevice Line Alloc" | `book_id`, `employee_code`, `name`, `department`, `category`, `service_line_id`, `sub_line`, `active`, `left_month` |
| `mis_employee_aliases` | Names seen in uploads | `employee_id`, `alias_key` (unique per book) |
| `mis_employee_periods` | Moves keep history | `employee_id`, `from_month`, `service_line_id`, `sub_line`, `department` |
| `mis_timesheet_columns` | Client columns, remembered | `book_id`, `column_key`, `column_name`, `kind` (`customer`, `internal`, `presales`), `customer_name` (groups two site columns of one customer) |
| `mis_timesheet_rows` | One per employee per upload | `upload_id`, `employee_id` (nullable until matched), `raw_code`, `raw_name`, `gross`, `timesheet_hours` |
| `mis_timesheet_hours` | Hours per client cell | `row_id`, `column_id`, `hours` |
| `mis_oh_alloc` | Corporate OH % per month | `month_id`, `service_line_id`, `pct` |
| `mis_versions` | A frozen published month | `book_id`, `month_id`, `seq`, `snapshot` jsonb (statement, service lines, customers, salary summary, KPIs, checks, accepted notes), `note`, `published_by`, `published_at` |
| `mis_cfo_notes` | AI and manual notes | `month_id`, `category`, `flag` (`info` or `needs_decision`), `text`, `source` (`ai`, `ai_edited`, `manual`), `status` (`draft`, `accepted`, `dropped`), `signal_ids` jsonb, `number_check` (`ok` or `failed`), `model`, `prompt_version`, `sort`, `created_by`, `accepted_by`, `accepted_at` |
| `mis_email_sends` | The Sent tab | `book_id`, `version_id`, `to`/`cc`/`bcc` text[], `subject`, `status`, `error`, `sent_by`, `created_at` |

Checks and the draft dashboard are **computed on read** from the applied uploads, the map and the allocation. Only versions are frozen.

---

## 2 · Domain logic: `src/lib/mis/` (pure, all unit-tested)

| File | Does | Reuses |
|---|---|---|
| `tb/parse-tally-tb.ts` | Tally TB xlsx → `{company, periodFrom, periodTo, lines[]}`. Reads the period text "1-Apr-26 to 30-Apr-26", finds the header row by "Particulars", handles Dr/Cr and brackets, and rejects non-xlsx by magic bytes. Also accepts the legacy workbook's "1. Paste TB" sheet | `PERIOD` regex, `amountOf` and the magic-byte check in `src/lib/receivables/tally-sales-register.ts` (lift shared bits to `src/lib/tally/tb-cells.ts`) |
| `setup/import-legacy.ts` | Reads a `<client>_MIS_*.xlsx` workbook's sheet "2. Mapping" (or V2 "Ledger Mapping") → service lines, report heads, ledger map | exceljs, `text()` from `src/lib/receivables/import-workbook.ts` |
| `statement/compute.ts` | Lines + map + OH % → head totals, service-line rows, gross contribution, EBITDA, PBT, PAT, unallocated OH. Uses the workbook's rule: EBITDA = Revenue − Direct − Overheads | none |
| `statement/checks.ts` | TB tallies · unmapped ledgers · invalid heads · OH % equals 100 or "not allocated" · entomo gross vs salary ledgers · employees unmatched | none |
| `timesheet/parse-entomo.ts` | entomo xlsx → rows. Chooses the sheet by month name (APR'26) or the user picks. Fixed columns: optional Employee ID, Employees Name, Gross Earnings, Timesheet Hours. Every other column is client hours. Stops at the second repeat of client names (the hand-made cost block). Ignores the Service Line, Sub-Line and Cost Per Hour columns if present | `parseWorkbook` and `headerScore` in `src/lib/labour-registers/parse.ts` |
| `timesheet/import-alloc.ts` | "Sevice Line Alloc" sheet → employee master rows (ID, name, department, revised category) | `parseWorkbook` |
| `timesheet/match.ts` | Row → employee by code, then alias, then normalised name (collapse spaces, case). Lists new employees and new columns | none |
| `timesheet/split.ts` | cost/hr = gross ÷ hours; cost per column = cost/hr × hours; unallocated = gross − Σ. Flags: hours ≠ Σ client hours, blank gross, hours with zero gross, hours identical to last month, cost/hr above 2× last month | none |
| `customers.ts` | Groups columns by `customer_name` · staff cost per customer and per service line · utilisation | none |
| `kpis.ts` | Revenue, EBITDA, EBITDA %, PAT, cash & bank closing, Δ vs previous month | none |
| `snapshot.ts` | Builds the `mis_versions.snapshot` object; one type is shared by the page, the email and the export | none |
| `notes/facts.ts` | Snapshot + previous month + YTD → facts pack, each fact with an id and a number | none |
| `notes/signals.ts` | Ranks the top 8 signals: big Δ, negative margins, failed or noted checks, unallocated cost | none |
| `notes/generate.ts` | Calls the model and returns notes as JSON | `getAskProvider()` with `outputSchema`, `maskingProvider` and `createAskMasker` (employee names masked), `meterProvider` and `systemRecordAskUsage`, the `askBudgets().dailyTokens` check, zod parse. Template: `summariseUpdate` in `src/lib/watch/summarise.ts`. New `AskPath` "mis-notes" in `src/lib/ask/paths.ts` |
| `notes/number-check.ts` | Every number in a note must match a fact (₹, L, Cr, %, h, rounding-tolerant); otherwise `failed` | none |
| `email.ts` | MIS email HTML and subject: KPI row, service-line table, top customers, accepted notes, Open in VCFO button | `renderEmailDocument`, `emailButton`, `escapeHtml`, `emailColor` in `src/lib/email/email-layout.ts`; style of `src/lib/receivables/summary-email.ts` |
| `xlsx.ts` | MIS pack workbook (summary, P&L, service lines, customers, salaries) plus the salaries sheet in today's layout (hours block, cost block) | `tablesWorkbook` in `src/lib/exports/table-xlsx.ts`, exceljs |
| `recipients.ts` | Lists: Same as last time · Book contacts · Start empty | `cleanRecipients` pattern in `src/lib/receivables/recipients.ts`, `isEmailAddress` and `splitTypedRecipients` in `src/lib/email/recipient-input.ts` |

---

## 3 · Repositories: `src/db/repositories/mis/` (the seam; `ctx: AuthContext` first)

**Access:**
- `shared.ts` exports `MisError` (`notFound`, `invalid`, `conflict`) and `assertMisRole`. `assertMisRole` refuses client, partner and developer before any query.
- `scopedBook(ctx, id)`: a book is editable by `isFirmWideAdmin`, its `manager_user_id`, or a `mis_book_editors` row. Anyone else gets `notFound`. This mirrors `scopedSheet` / `canEditSheet` in `receivables/shared.ts`.
- **Per-employee salary:** firm admins and the book manager only; editors see only totals.

| File | Functions |
|---|---|
| `books.ts` | `listMyBooks`, `createBook`, `updateBookSettings`, `addEditor`, `removeEditor` |
| `setup.ts` | `importLegacyMapping`, `listServiceLines`/`saveServiceLines`, `listReportHeads`/`saveReportHeads`, `saveLedgerMap` (merge), `setOhAlloc` |
| `uploads.ts` | `stageTbUpload`, `stageTimesheetUpload` (store the file in S3 via `src/storage/`, parse, keep stats), `applyUpload` (replaces the month's applied upload of the same kind), `discardUpload`, `listUploads` |
| `employees.ts` | `listEmployees`, `createEmployee`, `updateEmployee` (writes a period row when line or sub-line changes), `markLeft`, `addAlias`/`removeAlias`, `importAllocSheet`, `mapTimesheetColumn` |
| `dashboard.ts` | `getDraftMonth(ctx, bookId, month)`, which returns the same shape as a snapshot plus checks and `unpublishedChanges` |
| `notes.ts` | `listNotes`, `createManualNote`, `updateNote` (accept, edit → `ai_edited`, drop), `systemSaveDraftNotes`, `systemNotesJob` (status) |
| `versions.ts` | `publishMonth` (one transaction: snapshot, next `seq`, set `published_version_id`), `listVersions`, `getVersion` |
| `emails.ts` | `recordMisSend`, `finishMisSend`, `getMisSendStatus`, `listMisSends`, `lastRecipients` |
| `index.ts` | Re-exports |

Add an access row to `src/db/repositories/README.md`.

**Tests** (mocked db, like `announcements.test.ts`):
- A manager of another book gets not found.
- A lead who isn't an editor is refused.
- A client is refused before any `db` call.
- An editor gets no per-employee salary.

---

## 4 · API routes: `app/api/mis/`

**Shared helpers:** `_respond.ts` holds `guardMis()` (`requireAnyRole('super_admin','admin','manager','intern')`), `misError()` and `denied()`, copied from `app/api/receivables/_respond.ts`. Multipart uploads use `request.formData()` with a 10 MB limit.

| Route | Method | Calls |
|---|---|---|
| `books` | GET, POST | `listMyBooks`, `createBook` |
| `books/[id]` | GET `?month=` | `getDraftMonth` |
| `books/[id]/settings` | PATCH | `updateBookSettings`, editors |
| `books/[id]/setup/legacy` | POST (xlsx) | `importLegacyMapping` |
| `books/[id]/ledger-map` | PUT | `saveLedgerMap` |
| `books/[id]/service-lines` · `report-heads` | GET, PUT | setup |
| `books/[id]/uploads` | GET, POST (`file`, `kind`, `month`, `sheet?`) | `stage*Upload` |
| `uploads/[id]/apply` · `uploads/[id]` | POST · DELETE | `applyUpload` · `discardUpload` |
| `books/[id]/employees` | GET, POST | list, create |
| `books/[id]/employees/import` | POST (xlsx) | `importAllocSheet` |
| `employees/[id]` | PATCH | update, alias, left |
| `books/[id]/columns/[colId]` | PATCH | `mapTimesheetColumn` |
| `books/[id]/months/[month]/alloc` | PUT | `setOhAlloc` |
| `books/[id]/months/[month]/notes` | GET, POST | list, manual |
| `books/[id]/months/[month]/notes/generate` | POST → 202 `{jobId}`; GET `?job=` | queues `mis/notes.generate` |
| `notes/[id]` | PATCH | accept, edit, drop |
| `books/[id]/publish` | POST | `publishMonth` |
| `books/[id]/versions` · `versions/[id]` | GET | list, get |
| `books/[id]/send` | POST → 202 `{sendId}`; GET `?send=` | `assertOutlookReady`, `recordMisSend`, `after(() => deliverMis())` → `sendMailViaOutlook` with the xlsx attachment (`graphSendMail` takes attachments up to 3 MB) |
| `books/[id]/export` | GET `?version=&kind=pack|salaries` | `xlsx.ts` |

The send route copies `app/api/receivables/sheets/[id]/send-summary/route.ts`. Unlike receivables, it sends **one** email to the chosen To / Cc / Bcc with the MIS pack attached.

---

## 5 · Job: `src/jobs/mis-notes.ts`

- Event `mis/notes.generate` with `{bookId, month, options, requestedBy}`.
- Steps: build facts, rank signals, generate, number-check, then save drafts. Accepted notes are kept and only drafts are replaced.
- Settings: `retries: 1`, concurrency 1 per book.
- Register it in `app/api/inngest/route.ts` and `src/lib/dev/jobs-registry.ts`.
- If Inngest is down, run it inline: `try inngest.send … catch runInline()`, as `queueAskFill` does in `src/lib/ask/fill/run.ts`.
- If the provider returns null, or the AI is switched off, the route answers `ai_unavailable` and the card shows only "Write my own".

---

## 6 · UI: `src/views/mis/` + `src/hooks/use-mis.ts`

**Hook:** `use-mis.ts` uses React Query with keys `['mis','book',id,month]`, `['mis','versions',id]`, `['mis','employees',id]`, `['mis','uploads',id,month]`, `['mis','notes',id,month]` and `['mis','sends',id]`. It provides `useMisActions` (a mutations bag) and `misSendOutcome` / `notesJobOutcome` pollers. Pattern: `src/hooks/use-receivables.ts`.

| Component | Content | Reuses |
|---|---|---|
| `MisManager.tsx` | Header, book and month pickers, publish bar, tabs | `SpectrumTabs`, `FilterSelect`, `PublishBar` pattern (`src/views/receivables/manager/sheet/PublishBar.tsx`), `useOutlookStatus` |
| `dashboard/DashboardTab.tsx` | KPI tiles · revenue-by-line donut · revenue → PAT waterfall · service-line table · customers bars · staff-cost donut · checks · CFO notes card | `DashHero`, `DashSection`, `DashDataTable`, `StatCard`, `DashBarChart` |
| `dashboard/CfoNotesCard.tsx` | States: empty (Generate / Write my own, tone, count, focus), generating (steps), drafts (Accept / Edit / Drop / Rewrite, `[OK]` / `[!!]` numbers, Accept all OK), edit dialog | `AI_NOTICE_LABEL` from `src/lib/ask/ai-review.ts` |
| `salaries/SalariesTab.tsx` | Grid in today's layout, Cost/Hours toggle, flags, Excel | `DashDataTable` |
| `employees/EmployeesTab.tsx` | Master table, search/filter, add/edit drawer, aliases, history, Import "Sevice Line Alloc" | none |
| `uploads/UploadsTab.tsx` | Two drop zones (entomo, Tally TB), last-upload summary, Apply / Discard, then queued cards | upload pattern of `ApprovalPanel.tsx` |
| `uploads/NewEmployeeCard.tsx` · `NewColumnCard.tsx` · `NewLedgerCard.tsx` | Set up once, then next | none |
| `uploads/OhAllocCard.tsx` | % per service line, must total 100 or "Not allocated" | none |
| `versions/VersionsTab.tsx` | List, view, compare with previous | `VersionsTab` pattern |
| `send/ComposeMis.tsx` | Lists · To / Cc / Bcc chips · subject · include toggles · attach pack · preview · Send | `RecipientRow` (move it from `ComposeSummary.tsx` to `src/components/email/RecipientRow.tsx` with no behaviour change, and re-import it in receivables) |
| `sent/SentTab.tsx` | Sends with To/Cc, version, status, resend | `EmailLogTab` pattern |
| `BookSettingsDrawer.tsx` | Service lines, report heads, ledger map, import legacy MIS workbook, editors, targets | none |

**Charts:**
- Add `DashDonutChart` (a wrapper on `DonutRing` from `src/components/dash/charts.tsx`, using data-1..6 tokens and `ChartLegend`) and `DashWaterfall` (`DashBarChart` with `stackId` and a transparent base series) to `src/components/charts/` and its `index.ts`.
- Never import recharts in views.
- The Sankey and the heatmap wait for a later phase.

**Pages:** `app/app/{super,admin,manager,lead}/mis/page.tsx` each `pageMetadata("MIS", …)` and render `<MisManager path=…/>`.

**Sidebar:** `misItem(base)` in `src/components/shell/sidebar-items.ts` for every staff list, plus its `sidebar-items.test.ts` ordering. Also update `SHELL_PRIMARY_PATHS` (`shell-back.ts`) and `shell-crumbs.ts`.

---

## 7 · Build order

```
 M1 schema 0075 + repos + access tests
   |
 M2 Tally TB parse + legacy mapping import + statement + checks
   |      golden: pilot Apr-26 (script, real file stays local)
   |
 M3 employee master + entomo parse + match + split
   |      golden: entomo APR'26 sheet (script, local file)
   |
 M4 page shell + Uploads + Employees + Salaries tabs
   |
 M5 Dashboard tab + charts + publish/versions
   |
 M6 CFO notes: facts, signals, number check, job, card
   |
 M7 Send email + Sent tab + Excel pack
   |
 M8 docs, smoke spec, gate, deploy notes
```

| Step | Done when |
|---|---|
| M1 | `npm run typecheck && npm run test` green; access tests pass |
| M2 | `npm run mis:golden -- <client>_MIS_<month>.xlsx` prints the ledger count, 0 unmapped, TB tallies, and every Management Summary figure (revenue, EBITDA, unallocated OH, PAT, cash, each line), each "match" |
| M3 | `npm run mis:golden -- --timesheet <Cost-Centre…xlsx>` reproduces every cost cell of APR'26. May to Aug read without Employee ID. "Not found" rows land in new-employee queue |
| M4 | Upload both files in the browser, set up 3 new employees once, re-upload: nothing new asked |
| M5 | Dashboard equals the golden numbers; Update creates v1; Versions shows it |
| M6 | Generate on Apr-26 returns 3–5 notes; every `[OK]` number traces to a fact; an injected wrong number shows `[!!]` and blocks Accept; AI off → only "Write my own" |
| M7 | Send to self in To and Cc from Outlook; pack attached; Sent tab row; draft notes never in the email |
| M8 | `npm run check` green; `e2e/smoke.spec.ts` has `/app/{role}/mis` for super, admin, manager, lead; `npm run e2e:smoke` passes |

**Golden scripts:** `scripts/mis-golden.mjs` runs on local files only.
- Client data (TB, salaries) is **never committed**.
- Unit tests use small synthetic fixtures with the same shape: a title block, the period line, Dr/Cr, a duplicated client block, "Not found" rows and blank gross.

---

## 8 · Docs and deploy

- `docs/specs/mis/PLAN.md`: this plan plus the wireframes.
- `docs/context/notes/mis.md`: gotchas (entomo sheet layout, alias rules, number-check tolerance).
- `docs/context/STATE.md`: an MIS row.
- `src/lib/README.md`: one line for `mis/`.
- `HOW-TO-BUILD.md`: fix the stale `intern`/`RoleSidebar.tsx` page recipe while there.
- Deploy notes:
  - Apply migration `0075_mis` on RDS (both databases: `npm run db:migrate-demo:prod`) before the build that holds it.
  - Notes need `ASK_VCFO_ENABLED` and the provider set, as they are already.
  - Sending needs each user's Outlook connected.
- Do not commit until the owner asks; ask for the PR title before opening one.

---

## 9 · Open questions (do not block M1–M5)

1. Does entomo "Total_Earning" equal the sheet's "Gross Earnings"? This affects the reconcile check wording.
2. How should "Management" and "Client management" be treated? The default is overhead pools: corporate, and sales spread by OH %.
3. Should the client's "<Client>-Internal" column be internal, and "Future Client" / "Prospects" pre-sales? This is the default.
4. Who may receive the MIS by default? "Same as last time" covers month 2 onward; month 1 starts empty.
5. Later: an HR admin to check HRAPP Settings › Integration › OAuth Credentials, for the API route.
