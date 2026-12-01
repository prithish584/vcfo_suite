# Learnings

Gotchas found while building. Read at the start of every turn so a fresh context does not repeat a mistake.
One line each: date, what happened, what to do instead.

- 
- (2026-12-01) Baseline: run `node scripts/cp-css.mjs` once in a fresh worktree, or client-portal tests fail on missing css/ (gitignored, generated).
- (2026-12-01) Baseline: `src/lib/ask/agent/cancel.test.ts` "cancelOn matches…" times out at 5 s on main too (heavy dynamic import of @/jobs/ask-run). Give that test a longer timeout; do not weaken its assertions.
- (2026-12-01) `node_modules` is a symlink; `.gitignore` has `/node_modules` for it. Never `git add -A`.
