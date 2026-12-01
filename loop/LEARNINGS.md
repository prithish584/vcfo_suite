# Learnings

Gotchas found while building. Read at the start of every turn so a fresh context does not repeat a mistake.
One line each: date, what happened, what to do instead.

- 
- (2026-12-01) Baseline: run `node scripts/cp-css.mjs` once in a fresh worktree, or client-portal tests fail on missing css/ (gitignored, generated).
- (2026-12-01) Baseline: `src/lib/ask/agent/cancel.test.ts` "cancelOn matches…" times out at 5 s on main too (heavy dynamic import of @/jobs/ask-run). Give that test a longer timeout; do not weaken its assertions.
- (2026-12-01) `node_modules` is a symlink; `.gitignore` has `/node_modules` for it. Never `git add -A`.
- (2026-12-01) The assistant route is only visible on the `appendAskMessage` call (`path`), not on the emitted answer event; eval runners read it from that mock.
- (2026-12-01) A prompt like "Search for a similar name" enters the Do engine (`mayHoldValues`) and calls `createAskRun`; the general eval mock throws a sentinel there and scores it as the `fixed_workflow` route.
