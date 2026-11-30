# Decisions · MIS

Every major choice the spec did not make. The owner reads this at each milestone.

| # | Date | Choice | Reason | How to undo |
|---|---|---|---|---|
| 1 | 2026-11-30 | The loop folder is `docs/specs/mis/loop/`, not `loop/` at the repo root. | Keeps the root clean; the spec and its loop sit together. | Move the folder. |
| 2 | 2026-11-30 | Each finished item is committed on `claude/sweet-mendel-m3m4db`; nothing is pushed to `main`. | The owner asked to run the loop-engineer skill, whose turns end in a commit. That request is the "owner asks" that CLAUDE.md rule 8 needs. | `git reset` the branch. |
| 3 | 2026-11-30 | Gate per turn = `npm run typecheck` + `eslint` on the touched files + `vitest run` on the touched tests. The full `npm run check` runs at each milestone end. | The full suite takes about 4 minutes and 7,900 tests; MIS items touch only new files. | Set the gate to `npm run check` every turn. |
| 4 | 2026-11-30 | Milestone 1 is the pure engine and its golden checks; the tables come in Milestone 2. The spec's build order put the schema first. | Skill rule 2: build the verifier before the generator. The engine's numbers are the riskiest part. | Swap milestones 1 and 2. |
| 5 | 2026-11-30 | A fresh checkout needs `node scripts/cp-css.mjs` before the tests: 7 client-portal test files import the generated CSS. | Found at the baseline run; the CSS is generated, not committed. | None needed. |
| 6 | 2026-11-30 | `isZip`, `amountOf` and `PERIOD` in `src/lib/receivables/tally-sales-register.ts` are now exported and reused by the MIS trial-balance reader. | Reuse first; no behaviour change. | Copy the three helpers into `src/lib/mis/` and drop the exports. |
| 7 | 2026-11-30 | Real client files (the pilot client's TB, entomo salaries) are never committed. Unit tests build small synthetic workbooks in code; `scripts/mis-golden.ts` checks the real files from a local path. | Salaries and client books are confidential. | None. |
| 8 | 2026-11-30 | Until the owner answers Q2/Q3: "Management" → Corporate pool, "Client management" → its own overhead pool spread by OH %; the client's "<Client>-Internal" column → internal; "Future Client" / "Prospects" → pre-sales. All are editable settings, not code. | Spec section 9 defaults. | Change the column kinds / service-line kinds in the book's settings. |
| 9 | 2026-11-30 | The legacy import reads the pilot workbook's "2. Mapping" sheet only. The V2 workbook's "Ledger Mapping" sheet is not read. | Its rows are marked "Illustrative mapping" and map ledgers to Tally groups, not report heads. | Add a V2 reader in `setup/import-legacy.ts`. |
| 10 | 2026-11-30 | Checks have two kinds of failure: hard (TB tally, unmapped, OH % ≠ 100, unmatched employees) that only a data fix clears, and explained (profit vs Tally, entomo gross vs salary ledgers) that a written note turns into `noted`. OH "Not allocated" and NP "Not entered" are warnings, as in the workbook. | The spec says "checks OK or noted" but not which checks a note may clear. | Edit `NOTEABLE` in `src/lib/mis/statement/checks.ts`. |
| 11 | 2026-11-30 | The wireframes use sample names, salaries and addresses; the first commits held real employee names and salaries copied from the chat wireframes, and were rewritten before any push. | Decision 7: client data never goes in the repo. | None. |
