# Track C (M3) report, branch `loop/ask-m3`

Built unattended in a cloud session on 1 Dec 2026. Every item below was committed only after `npm run check`
was green (typecheck 0 errors, lint 0 errors and 608 warnings, the same count as before the track started,
vitest all passing). The track ended at 785 test files passed and 2 skipped; 8030 tests passed and 50 skipped.

Database: a local Postgres 16 with pgvector was started in the container and all 75 migrations applied
(`npm run db:migrate`). The unit suite mocks the database, so it did not need it; the two skipped files
are the opt-in real-database demo-isolation tests, which need seeded demo data and a separate URL.

| Item | Done | Commit | Gate | Shared files touched |
|---|---|---|---|---|
| 3.1 Roles widened (chatScope, STAFF_ROLES) | Yes. The WIP commit was reviewed, found complete and amended into a proper commit | `6b93abf` | green | `src/lib/auth.ts`, `src/auth/guards.ts` (AuthContext `chat`), engagements repository `scope.ts` and `read.ts`, `src/lib/actions/shared.ts`, `checklist/set-response.ts`, `src/lib/ask/agent/run.ts`, `agent/tools.ts`, `src/lib/ask/pipeline.ts` |
| 3.6 Raise config defaults | Yes | `c1d6473` | green | `src/lib/ask/config.ts`, `.env.example`, `docs/context/notes/ask-agent.md`, one mocked value in `src/lib/ask/__tests__/pipeline.test.ts` (the daily-budget test now mocks the new 10M default; its assertions are unchanged) |
| 3.3 calculate read tool | Yes | `e21f16a` | green | `src/lib/ask/tools/connectors/index.ts` and its count test (24 to 25) |
| 3.2 queryRecords read tool | Yes | `560c7f2` | green | `connectors/index.ts` and its count test (25 to 26); `connectors/receivables.ts` now exports `readSheets` and `SheetInvoices` |
| 3.4 records.update action (T2) | Yes | `1f20fff` | green | `src/lib/actions/registry.ts` (one `records` line); `query-records.ts` rows for tasks and requests now carry their id |
| 3.5 email.send and whatsapp.send (T3) | Yes | `9a66c7d` | green | `src/lib/actions/registry.ts` (`email` and `whatsapp` lines) |
| 3.7, 3.8 | Not in this track (they run after merge) | | | |

Every item also appended one row to `loop/DECISIONS.md` (#23 to #26). `loop/fix_plan.json` was not edited.

## Merge notes for the other tracks
- `src/lib/ask/tools/connectors/index.test.ts` holds an exact tool count. This track moved it from 24 to 26
  (calculate and queryRecords, inserted before the Phase 4 reads). A track that adds connector tools will
  conflict on that one line; the right value is the sum.
- `src/lib/actions/registry.ts` gained three areas (`records`, `email`, `whatsapp`) after `agents`. M2's new
  areas (clients, fill) go beside them.
- `chatScope` only widens the engagements scope (`scopeFor`, `assertEngagementAccess`), which every staff
  read in chat already goes through (`listEngagements`, `listChecklistIndex`, `getFilings`, `listTasks`,
  `listDocumentRequests`). Receivables keep their own sheet access. Actions and writes keep the person's
  own scope (DECISIONS #8).

## Needs the owner
1. **TDS rates.** `calculate` uses a small table by the familiar section names (194A, 194C, 194H, 194I,
   194J, 194Q, 194T and 206AA at 20% without a PAN). The Income-tax Act, 2025 took effect on 1 April 2026
   and renumbers these sections; please confirm the rates and labels the firm wants. A rate passed in the
   call always wins.
2. **Email recipients.** `email.send` may only write to people on the project (its clients, leads,
   managers and admins) or the sender. Say if staff should be able to email any address from chat.
3. **WhatsApp wording.** WhatsApp allows only approved templates, so `whatsapp.send` uses the existing
   `client_reminder` template ("company, item"). A free-form or new template needs Meta approval first.
4. **records.update fields.** The allow-list is task status, due date and notes; document request status
   and label ("received" means approved); project stage and health. Name any other field you want.
5. **calculate parser.** Hand-written because this track may not add a dependency (P1 proposed mathjs).
6. Live check: none of the new tools or cards has been tried against real Bedrock, SES or WhatsApp.
