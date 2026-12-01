# How to build and test this project (loop/ask-general)

Read `CLAUDE.md` first: golden rules (only `src/db/repositories/*` import `db`; every repository takes an AuthContext; plain full-sentence comments; reuse before writing).

## Run
- `node_modules` is a symlink to the main checkout. Never `git add -A`; stage only files you changed by path.
- Dev server: `npm run dev` (needs `npm run infra:up` Docker Postgres + MinIO; `.env.local` is present). Use port 3200 if 3000 is busy: `PORT=3200 npm run dev`.

## Gate (must pass before every commit)
- `npm run check` (typecheck + lint + vitest). Lint: 0 errors; do not add warnings.
- Eval subset for the current milestone: `tests/ask/evals/` (see SPEC "Verification").

## Conventions
- Ask VCFO code: `src/lib/ask/` (pipeline.ts, agent/, fill/, do/, tools/connectors/). Actions: `src/lib/actions/<area>/` registered in `src/lib/actions/registry.ts`.
- Tests sit beside the code (`*.test.ts`). Agent e2e with mocked model: `src/lib/agent-runs/e2e-mock.test.ts`.
- Next.js 16: read `node_modules/next/dist/docs/` before writing a route.
- Design: `TASTE.md`, `docs/design/design-tokens.json`, `docs/context/notes/design-system.md`, Spectrum parts in `src/components/ui/`.
- Never deploy, never touch RDS/AWS, never push. Secrets not in `.env.local` → stop with STATUS: NEEDS_OWNER.
