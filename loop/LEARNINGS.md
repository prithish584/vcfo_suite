# Learnings

Gotchas found while building. Read at the start of every turn so a fresh context does not repeat a mistake.
One line each: date, what happened, what to do instead.

- 
- (2026-12-01) Baseline: run `node scripts/cp-css.mjs` once in a fresh worktree, or client-portal tests fail on missing css/ (gitignored, generated).
- (2026-12-01) Baseline: `src/lib/ask/agent/cancel.test.ts` "cancelOn matches…" times out at 5 s on main too (heavy dynamic import of @/jobs/ask-run). Give that test a longer timeout; do not weaken its assertions.
- (2026-12-01) `node_modules` is a symlink; `.gitignore` has `/node_modules` for it. Never `git add -A`.
- (2026-12-01) The assistant route is only visible on the `appendAskMessage` call (`path`), not on the emitted answer event; eval runners read it from that mock.
- (2026-12-01) A prompt like "Search for a similar name" enters the Do engine (`mayHoldValues`) and calls `createAskRun`; the general eval mock throws a sentinel there and scores it as the `fixed_workflow` route.
- (2026-12-01) Ask shells: admin, manager and intern use the `admin` shell; only super_admin uses `super` (`src/lib/ask/access.ts` shellAllowedForRole). The eval runner must map roles that way.
- (2026-12-01) The pipeline calls `findOpenFillCardDetails` (ask-changesets) for staff; eval runners must mock it or they hit Postgres.
- (2026-12-01) Under full-suite load, tests that first-import `src/lib/actions/registry` can pass 5 s (capabilities.test.ts, set-field.test.ts). Give them a 30 s timeout; never run vitest in parallel with the gate.
- (2026-12-01) `pkill -f <pattern>` also kills the Bash tool's own shell when the pattern is in its command line; use `pgrep` plus the PID, or TaskStop.
- (2026-12-01) A handed-over agent state may end with an assistant turn whose tool calls have not run; runAgentTurns runs those first. Anything that edits agent state must keep that last message intact.
- (2026-12-01) `embeddings.test.ts` went red only in the full suite: the client and the command came from two separate dynamic imports of `@aws-sdk/client-bedrock-runtime` and the real client met the mocked command (`command.resolveMiddleware is not a function`). Load an SDK once per provider and take every export from that one import.
- (2026-12-01) lockEngagement only reports an unknown client (`mentioned`) for "for/to/of/in <Capitalised Name>"; a lowercase name in a test message gives `mentioned: null`, not a hand-over.
- (2026-12-01) A fresh clone fails typecheck on every CSS import: next-env.d.ts imports .next/types, which only exist after `npx next typegen` (or a dev/build run). Run it once before the gate.
- (2026-12-01) Browser check of one component without Postgres: put an entry file under loop/logs (esbuild must resolve react from the repo), bundle it with `npx esbuild --alias:@=./src --jsx=automatic`, build CSS with `npx tailwindcss -c <config whose content lists the component> -i app/globals.css`, and launch Playwright with `executablePath: '/opt/pw-browsers/chromium'` (the repo's Playwright version has no browser here).
- (2026-12-01) Cloud container: there is no Docker. Postgres 16 is installed but not running; run `initdb` as the `postgres` user in a directory it owns (not under /tmp/claude-0), and `apt-get install postgresql-16-pgvector` first, or migration 0001 fails on `CREATE EXTENSION vector`.
- (2026-12-01) An action's name prefix must equal its registry area key, not its folder: two areas can load from one folder (`email`, `whatsapp` from `actions/messaging`).
- (2026-12-01) ESLint lints the gitignored loop/logs folder too: delete any .ts or .tsx scratch entry files there after a browser check, or the warning count moves. A browser bundle that pulls next/link needs `process` defined (an esbuild banner `globalThis.process = { env: {} }`).
- (2026-12-01) The agent's closing line may only state dates found in that run's tool results (`validateAnswer` via `closingAnswer`); anything else becomes UNCHECKED_CLOSE_COPY. Scripted eval replies must take their dates from a tool the case calls, or use "by the 7th" phrasing, and eval fixtures need a fixed `now`.
- Graph tests run in jsdom, which has no AbortSignal.timeout: use AbortController + setTimeout (src/lib/sharepoint/graph.ts).
