# Progress · MIS

One line per finished turn: date, item, result, commit.

| Date | Item | Result | Commit |
|---|---|---|---|
| 2026-11-30 | 1.1 Tally TB reader | green: 10 tests; real pilot TB file reads 188 ledgers, Dr = Cr | (this commit) |
| 2026-11-30 | 1.2 Legacy mapping import | green: 6 tests; real pilot workbook gives 7 lines (Corporate = pool), 30 heads, 189 ledgers, 0 warnings | (this commit) |
| 2026-11-30 | 1.3 Statement | green: 6 tests; real pilot workbook: revenue, EBITDA, PAT, cash and every line equal the workbook's | (this commit) |
| 2026-11-30 | 1.4 Checks | green: 8 tests (hard fails, noteable fails, OH %, NP, salary) | (this commit) |
| 2026-11-30 | 1.5 Golden script (TB) | green: `npm run mis:golden -- <client>_MIS_<month>.xlsx` → all 36 figures match the workbook, exit 0 | (this commit) |
| 2026-11-30 | 1.6 entomo sheet reader | green: 7 tests; real file: 5 month sheets, APR'26 52 rows × 20 client columns, MAY–AUG read without Employee ID | (this commit) |
| 2026-11-30 | 1.7 Service Line Alloc import | green: 3 tests; real sheet: 81 employees, all with ID; categories TA 31, BSS (HR Ops 17, IT and Admin 10, Finance 1), Client mgmt 12, Management 9, Workspace 1 | (this commit) |
| 2026-11-30 | 1.8 Matcher | green: 5 tests (code with zeros, name/alias, ambiguous not guessed, new columns) | (this commit) |
| 2026-11-30 | 1.9 Salary split | green: 7 tests (formula, paisa rounding, unallocated, five flags) | (this commit) |
| 2026-11-30 | 1.10 Customer summary | green: 3 tests (site columns grouped, internal/pre-sales apart, by line, totals) | (this commit) |
| 2026-11-30 | 1.11 Golden script (timesheet) | green: APR–AUG'26, 5,473 cost cells and every cost/hr equal the sheet's cost block; 49–54 of 52–56 rows matched from the 81-person master | (this commit) |
| 2026-11-30 | Milestone 1 gate | green: npm run check (typecheck, lint, 7,939 tests in 781 files). Stopped for the owner's review. | (this commit) |
| 2026-11-30 | 2.1 Schema + migration 0075_mis | green: typecheck, lint; 18 CREATE TABLE, no ALTER/DROP of existing tables. Not applied to a database (no Docker here). | (this commit) |
| 2026-11-30 | 2.2 Access + books repository | green: 19 tests (refused before query, cross-manager not found, editor vs manager, lead never manages, merge settings) | (this commit) |
| 2026-11-30 | 2.3 Setup repository | green: 10 tests (manager-only lines/heads, editor maps ledgers, merge keyed by ledgerKey, OH % per month with book default) | (this commit) |
| 2026-11-30 | 2.4 Uploads repository | green: 7 tests (TB staged with month from file, unmapped listed, S3 key; timesheet rows/hours, match, new people and columns; apply retires the previous file; size/format refusals; cross-book not found) | (this commit) |
| 2026-11-30 | 2.5 Employees repository | green: 10 tests (card set-up with period and alias, code clash ignoring zeros, move needs from-month and writes a period, alias clash, alloc import by line code with sub-lines and unassigned categories, column kinds). The per-employee salary rule is tested with the dashboard in 2.6. | (this commit) |
| 2026-11-30 | 2.6 KPIs, month assembly, dashboard | green: 7 pure tests (statement, KPIs with last month, salary summary, reconcile, unmatched blocks publish) + 5 repository tests (editor gets no per-employee split or gross, access, check notes merge) | (this commit) |
| 2026-11-30 | 2.7 Versions repository | green: 6 tests (next seq, first is 1, blocked on failing checks with no write, editor cannot publish, cross-book not found, editor reads a version) | (this commit) |
| 2026-11-30 | 2.8 Notes + emails repositories | green: 14 tests (accept blocked on unchecked numbers, edit clears it, manual note accepted, drafts replaced keeping accepted, one run at a time; recipients cleaned and de-duplicated, version must be the book's, editor cannot send, last successful recipients) | (this commit) |
| 2026-11-30 | 2.9 README access row + milestone 2 gate | green: npm run check (typecheck, lint 0 errors / 608 warnings, none in MIS files and the same count before MIS, 8,017 tests in 790 files). Stopped for the owner's review. | (this commit) |
| 2026-11-30 | 3.1 Route helpers + books routes | green: 7 route tests (guard blocks before repo, list, create 201, body 400 before repo, error mapping, month required) | (this commit) |
| 2026-11-30 | 3.2 Upload, apply, discard routes | green: 5 route tests (TB and timesheet staging, refusals before the repository, parser code passed through, apply). Route tests run in the node environment (jsdom hangs on multipart). | (this commit) |
| 2026-11-30 | 3.3 Employees, columns, alloc-import routes (+ set-up, ledger-map, month checks, OH % routes the cards need) | green: 8 route tests (action dispatch, unknown action 400, alloc sheet import and refusal, column kind, ledger map, OH % bound, month checks) | (this commit) |
| 2026-11-30 | 3.4 use-mis hook + wire types | green: 4 tests (body on success, error code to words with code kept, fallbacks, month-scoped keys) | (this commit) |
| 2026-11-30 | 3.5 Page shell, role pages, sidebar, crumbs | green: 4 view tests (start offered to managers only, lead told to ask, book + month from the address with checks and status, published chip) + 5 sidebar tests (MIS after Budgets for admin, manager, lead, super admin; none for client); shell crumbs and back paths pass | (this commit) |
| 2026-11-30 | 3.6 Uploads tab + new ledger / employee / column cards (+ set-up import when the book has none) | green: 3 view tests (TB upload as tb with result and Apply, timesheet asks for the page month, cards for unmapped ledger, new person, new column, ledger mapping saved) | (this commit) |
| 2026-11-30 | 3.7 Employees tab | green: 4 view tests (line or category shown, alias search and no-line filter, a line move asks from which month and sends it, import only for the manager) | (this commit) |
| 2026-11-30 | 3.8 Salaries tab | green: 3 view tests (one row per person and column per client, cost/hours switch, flags in words, editors see totals by customer only) | (this commit) |
| 2026-11-30 | Milestone 3 gate | first run red: `no-dashed-edges` caught the dashed drop-zone border (owner's no-dashed-edges rule); made solid. Second run green: typecheck, lint 0 errors / 612 warnings (+4, the `export const metadata` line every page has), 8,064 tests in 798 files. Stopped for the owner's review. | (this commit) |
| 2026-11-30 | 4.1 Donut and waterfall charts | green: 3 tests (donut parts and shares, losses kept out of the ring, legend values, waterfall stacking). Added CHART_DATA (data-1..6) to the chart theme. | (this commit) |
| 2026-11-30 | 4.2 Dashboard tab | green: 4 view tests (KPI tiles with change vs last month, service lines with unallocated OH and total, customers with internal time as overhead, staff cost by line, no customer cards without a timesheet) | (this commit) |
| 2026-11-30 | 4.3 OH allocation card + check notes + Tally net profit | green: 3 view tests (revenue lines only, 100% status, saves fractions; note only on explainable checks; Tally NP with commas). Route was built in 3.3. | (this commit) |
| 2026-11-30 | 4.4 Update (publish) + Versions tab | green: 3 route tests, 2 compare tests, 4 view tests (publish with note, off while a check fails, editor cannot publish, versions list and compare) | (this commit) |
| 2026-11-30 | Milestone 4 gate | green: typecheck, lint 0 errors / 612 warnings (no new), 8,083 tests in 804 files | (this commit) |
| 2026-11-30 | 5.1 Facts pack + signal ranking | green: 5 tests (ids, % in percent, changes vs last month, no person in salary facts; failing check > loss line > big move; OH, utilisation, concentration; quiet month gets a summary) | (this commit) |
| 2026-11-30 | 5.2 Number check | green: 6 tests (₹ / Rs / L / Cr / % / pts / h at the precision written; years and small bare numbers skipped; a loss written as a positive amount passes; an unknown ₹80 L or 21% fails) | (this commit) |
| 2026-11-30 | 5.3 Note generator + Ask path mis_notes | green: 5 tests (null with no model, kill switch or spent budget and no call; number check per note, unknown signal ids dropped, spend recorded on mis_notes; customer names masked to the model and restored; count cap; non-JSON reply fails) | (this commit) |
| 2026-11-30 | 5.4 Notes job + routes | green: 3 run tests (drafts saved with number check, running → done; ai_unavailable and errors mark failed; queued vs inline fallback) and 4 route tests (list + write my own; Generate 202 with options; 503 ai_unavailable, 409 notes_running; accept / edit / drop, 409 numbers_unchecked) | (this commit) |
| 2026-11-30 | 5.5 CFO notes card | green: 5 render tests (Generate with tone, count and focus; steps while running; [!!] blocks Accept and Accept all takes only checked drafts; edit and write-my-own through the dialog; AI not set up hides Generate) | (this commit) |
| 2026-11-30 | Milestone 5 gate | green: typecheck, lint 0 errors / 612 warnings (no new), 8,111 tests in 810 files. The first run had one failure in `src/lib/ask/embeddings/embeddings.test.ts` (mocked Bedrock SDK, "resolveMiddleware is not a function"), which passes alone and on the rerun; it is not MIS code. | (this commit) |
| 2026-11-30 | 6.1 MIS email | green: 3 tests (subject with month and EBITDA; KPIs, service lines in lakh with unallocated OH and total, customers only, decisions first, text escaped; parts switched off, salary totals only on request). Formatters moved to `src/lib/mis/format.ts` (views re-export). | (this commit) |
