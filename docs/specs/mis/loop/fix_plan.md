# Fix plan · MIS

Spec: `docs/specs/mis/PLAN.md` and `docs/specs/mis/WIREFRAMES.md` (frozen).
The loop takes the first open item. One item per turn. A milestone ends with the owner's review.

## Owner must choose

(Open questions from the spec, section 9. The build uses the defaults below until the owner answers;
each default is in `DECISIONS.md`.)

- (Answered by the owner on 30 Nov 2026: Q1 yes, Q2 yes, Q3 yes, Q4 the default. Decision 23.)
- Q1 Is entomo/HRAPP "Total_Earning" the same as the sheet's "Gross Earnings"? (affects the reconcile check's wording only)
- Q2 "Management" and "Client management": default = overhead pools (Corporate; sales spread by OH %).
- Q3 the client's "<Client>-Internal" column = internal, "Future Client" / "Prospects" = pre-sales: default yes.
- Q4 Default MIS recipients: "Same as last time" from month 2; month 1 starts empty.

## Milestone 1: the engine reproduces the pilot client's workbooks (review: reviewed by the owner, 30 Nov: "go milestone 2")

Verifier first: pure code under `src/lib/mis/`, unit tests on synthetic files, and a golden script
that the owner runs on the real files (client data is never committed).

- [x] 1.1 Tally TB parser `src/lib/mis/tb/parse-tally-tb.ts`. Test: `src/lib/mis/tb/parse-tally-tb.test.ts` proves title/period/header detection, month amount = Dr − Cr, the workbook's closing-sign rule, Dr/Cr suffixes, group rows and Grand Total skipped, "1. Paste TB" sheet preferred, non-xlsx refused.
- [x] 1.2 Legacy mapping import `src/lib/mis/setup/import-legacy.ts`. Test: `import-legacy.test.ts` proves service lines, report heads (type + line) and ledger → head map are read from a "2. Mapping" sheet, and OH % from rows 11–16.
- [x] 1.3 Statement `src/lib/mis/statement/compute.ts`. Test: `compute.test.ts` proves revenue/direct/OH signs, service-line rows, corporate pool allocated or unallocated, EBITDA, PBT, PAT, cash closing, unmapped list — matching the workbook formulas.
- [x] 1.4 Checks `src/lib/mis/statement/checks.ts`. Test: `checks.test.ts` proves TB tallies, unmapped, invalid head, OH % (OK / Not allocated / Must total 100%), NP cross-check, overall status.
- [x] 1.5 Golden script `scripts/mis-golden.ts` (TB). Proof: run on the pilot client's MIS workbook prints the ledger count, 0 unmapped and every Management Summary figure, each "match".
- [x] 1.6 entomo sheet parser `src/lib/mis/timesheet/parse-entomo.ts`. Test: `parse-entomo.test.ts` proves sheet choice by month, optional Employee ID, fixed columns, client columns, the duplicated cost block ignored, Service Line / Sub-Line / Cost Per Hour ignored.
- [x] 1.7 "Sevice Line Alloc" import `src/lib/mis/timesheet/import-alloc.ts`. Test: `import-alloc.test.ts`.
- [x] 1.8 Matcher `src/lib/mis/timesheet/match.ts`. Test: `match.test.ts` proves code → alias → normalised name, new employees and new columns listed.
- [x] 1.9 Split `src/lib/mis/timesheet/split.ts`. Test: `split.test.ts` proves cost/hr, cost per column = workbook formula, unallocated, and the five flags.
- [x] 1.10 Customer summary `src/lib/mis/customers.ts`. Test: `customers.test.ts` proves grouping (two columns, one customer), kinds, by-line totals, utilisation.
- [x] 1.11 Golden script, timesheet mode. Proof: run on `Cost-Centre_TimeSheet_Allocation.xlsx` reproduces every cost cell of APR'26; MAY'26–AUG'26 read without Employee ID.

## Milestone 2: tables and repositories (review: reviewed by the owner, 30 Nov: "go milestone 3")

- [x] 2.1 `src/db/schema-mis.ts` + migration `0075_mis` (additive). Test: typecheck; `db:generate` produces only CREATE statements.
- [x] 2.2 `src/db/repositories/mis/shared.ts` + `books.ts` (scopedBook, list/create/editors). Test: `books.test.ts` cross-tenant (other manager → not found; lead not editor → not found; client refused before db).
- [x] 2.3 `setup.ts` (service lines, heads, ledger map merge, legacy import, OH %). Test: `setup.test.ts`.
- [x] 2.4 `uploads.ts` (stage TB / timesheet to S3 + rows, apply, discard, list). Test: `uploads.test.ts`.
- [x] 2.5 `employees.ts` (master, aliases, periods, alloc import, column mapping). Test: `employees.test.ts` incl. editor sees no per-employee salary.
- [x] 2.6 `src/lib/mis/kpis.ts` + `snapshot.ts` + `dashboard.ts` getDraftMonth. Test: `snapshot.test.ts`, `dashboard.test.ts`.
- [x] 2.7 `versions.ts` (publish in one transaction, list, get). Test: `versions.test.ts`.
- [x] 2.8 `notes.ts` and `emails.ts` repositories. Test: `notes.test.ts`, `emails.test.ts`.
- [x] 2.9 README access row. Full `npm run check`.

## Milestone 3: routes and the page with Uploads, Employees, Salaries (review: owner said "build all milestones", 30 Nov)

- [x] 3.1 `app/api/mis/_respond.ts` + books routes. Test: route test for guard + error mapping.
- [x] 3.2 Upload, apply, discard routes (10 MB). Test: route test.
- [x] 3.3 Employees, columns, alloc-import routes. Test: route test.
- [x] 3.4 `src/hooks/use-mis.ts`. Test: hook test (keys, error text).
- [x] 3.5 `MisManager.tsx` shell, pages for super/admin/manager/lead, sidebar item. Test: `sidebar-items.test.ts`, view render test.
- [x] 3.6 Uploads tab + New employee / column / ledger cards. Test: render test.
- [x] 3.7 Employees tab. Test: render test.
- [x] 3.8 Salaries tab (cost/hours grid, flags, Excel). Test: render test.

## Milestone 4: dashboard, charts, publish (review: in the end-of-run review)

- [x] 4.1 `DashDonutChart`, `DashWaterfall` in `src/components/charts/`. Test: render tests.
- [x] 4.2 Dashboard tab (KPIs, donuts, waterfall, service lines, customers, checks). Test: render test with a snapshot fixture.
- [x] 4.3 OH allocation card + route. Test.
- [x] 4.4 Publish bar, publish route, Versions tab (view, compare). Test.

## Milestone 5: AI CFO notes (review: in the end-of-run review)

- [x] 5.1 `notes/facts.ts` + `notes/signals.ts`. Test: facts ids/numbers, ranking.
- [x] 5.2 `notes/number-check.ts`. Test: ₹ / L / Cr / % / h, rounding, injected wrong number fails.
- [x] 5.3 `notes/generate.ts` (provider, mask, meter, schema, zod) + AskPath "mis-notes". Test: provider stubbed via `setAskProviderForTests`.
- [x] 5.4 Job `src/jobs/mis-notes.ts` + registry + generate/notes routes. Test: job test with inline fallback.
- [x] 5.5 CFO notes card (empty / generating / drafts / edit). Test: render test; [!!] blocks Accept.

## Milestone 6: send, Sent tab, Excel pack (review: in the end-of-run review)

- [x] 6.1 `src/lib/mis/email.ts` (HTML + subject, accepted notes only). Test.
- [x] 6.2 `src/lib/mis/xlsx.ts` (pack + salaries layout). Test: workbook sheets and cells.
- [x] 6.3 Move `RecipientRow` to `src/components/email/RecipientRow.tsx` (no behaviour change). Test: receivables tests stay green.
- [x] 6.4 Send route (202 + poll, Outlook, attachment) + export route. Test: route test with Outlook mocked.
- [x] 6.5 Compose dialog + Sent tab. Test: render test.

## Milestone 7: docs, smoke, deploy notes (review: in the end-of-run review)

- [x] 7.1 `docs/context/notes/mis.md`, STATE.md row, `src/lib/README.md` line, HOW-TO-BUILD page recipe fix.
- [x] 7.2 `e2e/smoke.spec.ts` routes for super/admin/manager/lead. Full `npm run check`.
