# CLAUDE.md — working instructions for Claude Code

## What this is

VCFO Suite is a compliance cockpit for an Indian professional-services firm (SBC). It runs
company incorporation end to end (client questionnaire, the 34-step SPICe+ checklist,
generated MCA documents, board resolutions) and then the recurring compliance calendar.
Five roles share one app: `super_admin`, `admin`, `manager`, `intern` (project lead) and
`client`. Clients get their own portal shell; staff share the "noir" shell.

It is **not** a scaffold any more. Everything in `docs/context/STATE.md` marked done is built,
typechecked and deployed to AWS App Runner (`vcfosuite.com`). Read `docs/context/STATE.md`
and `docs/STATUS.md` at the start of every session, and update `STATE.md` when you finish work.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript (non-strict) · Postgres via Drizzle ·
Auth.js v5 · S3 (MinIO locally) · Inngest jobs · Resend or SES email · AWS End User Messaging
for WhatsApp · Tailwind 3 with shadcn-style components · Vitest + Testing Library · Playwright.
Terraform in `infra/` deploys App Runner + RDS + S3 + Secrets Manager + SES.

## How to run

```bash
cp .env.example .env.local      # set AUTH_SECRET with: openssl rand -base64 32
npm install
npm run infra:up                # Docker Postgres (user vcfo) + MinIO; idempotent
npm run db:migrate              # apply src/db/migrations (db:generate after schema edits)
npm run db:seed                 # @vcfo.local logins; npm run db:seed-demo adds demo firms
npm run dev                     # http://localhost:3000 (dev:lan binds 0.0.0.0 for phones)
npm run check                   # the gate: typecheck, lint, test (fails fast)
npm run e2e:smoke               # every page, every role (needs db:seed-demo); npm run e2e = all specs
```

Demo logins are listed in `README.md` and `docs/context/STATE.md`. Gotchas for Docker, LAN
access, tunnels and Auth.js URLs are in `docs/context/notes/tooling.md`.

## Folder map

- `app/` — Next.js routes only. `app/app/{super,admin,manager,lead,client}` are thin shells
  that render a view; `app/api/*` are the ~35 route handlers; `app/globals.css` holds tokens.
- `src/views/` — the real page components, one folder per area and role.
- `src/components/` — shared UI. `shell/` (staff sidebar, top bar), `dash/` (DashHero,
  DashSection), `ui/` (shadcn primitives), `client-portal/` (the client shell and pages),
  `intern/`, `charts/`, `incorporation/`, `compliances/`, `ask/`.
- `src/lib/` — domain logic, one folder per area (one line each in `src/lib/README.md`):
  `checklist/` (34-step validation and gating), `board-resolution/` and `incorporation-docs/`
  (docx), `incorporation/`, `projects/`, `compliance/`, `doc-pack/`, `ask/`, `email/`, `notify/`.
  Generic helpers (`utils.ts`, `auth.ts`, `slug.ts`) sit at the top; tests sit beside the code.
- `src/data/` — pure data: `checklist.ts` (the 34 steps), obligations, NIC codes, Ask topics.
- `src/db/` — the seam: Drizzle client, `schema*.ts`, `migrations/`, `repositories/`. Large
  repositories are folders (`engagements/`, `credentials/`) whose `index.ts` keeps the import path.
- `src/auth/` — Auth.js config and role guards. `src/storage/` — S3 helpers.
  `src/jobs/` — Inngest functions. `src/context/` — client state (`app-provider/` holds the
  provider's concerns). `src/hooks/` — shared React Query and UI hooks (`use-*.ts`; Ask
  hooks in `hooks/ask/`).
- `scripts/` — seeds, docx template builders, `cp-css.mjs`, `design-tokens-*.mjs`.
- `docs/` — `context/` (live memory), `specs/` (feature specs and the client portal
  prototype), `design/` (the design system), `STATUS.md` (branch status and refactor list),
  `QUESTIONS.md` (open owner decisions), `archive/`, `reference/`, `research_notes/`.
- `loop/` — loop-engineer state (plan, progress, decisions). `extensions/vcfo-assist/` — the browser
  extension. `tools/` — local helpers such as the Tally connector. `services/` — side services.
- `e2e/`, `tests/ask/` — Playwright specs and Ask VCFO evals. `infra/` — Terraform.
  `public/templates/` — .docx templates. `certs/` — public RDS CA bundle (not a secret).

## Golden rules (unchanged from the original build)

1. **The seam is sacred.** Only `src/db/repositories/*` may import `db`. Views, domain logic
   and routes call repositories. Never import `db` or `s3` in a component.
2. **Every repository takes an `AuthContext` and scopes by role.** The rules are in
   `src/db/repositories/README.md` and `docs/context/notes/data-access.md`; access control
   lives there, not in Postgres RLS.
3. **Do not rewrite the ported domain code** (`src/lib/checklist/`, the docx generators,
   `src/lib/compliance/`, `src/data/checklist.ts`) unless a test fails or a spec asks for it.
4. **Dev/prod parity.** Local uses Docker Postgres + MinIO; AWS uses RDS + S3. Everything
   flows through env vars; never hardcode an endpoint.
5. **Verify each phase** with `npm run typecheck && npm run test` before moving on.
6. **Outbound messaging is additive.** Email (`EMAIL_PROVIDER=resend|ses`,
   `src/lib/email/send-email.ts`) is the system of record. WhatsApp
   (`src/lib/notify/send-whatsapp.ts`) is an outbound-only nudge; a WhatsApp failure must never
   slow or block the email path. Setup and templates: `docs/context/notes/aws.md`.
7. Do not reintroduce Supabase. Do not add Kubernetes, microservices or Lambda-everything.
   Do not put secrets in the client bundle or commit `.env.local`. Do not bypass the seam
   "for just one query".
8. Write docs and comments in plain full sentences. Do not commit unless the owner asks.
9. **Ask the owner for the pull request name before creating one.** Never pick the title
   yourself; ask, wait for the answer, and use it as the title.

## Conventions

- **Design tokens.** `docs/design/design-tokens.json` is the source of truth.
  `node scripts/design-tokens-css.mjs --write` regenerates the block between the
  `@design-tokens` markers in `app/globals.css`; `node scripts/design-tokens-check.mjs` is the
  contrast gate. Token names are semantic (`surface`, `line`, `ink`, `brand`, `highlight`,
  `positive`/`warning`/`danger`/`info`, `side*`, `data-1..6`). Old names (`--primary`,
  `--gold`, `--accent-*`, `--phase-*`, `--role-*`) are aliases until 2026-11-30. Rules and the
  canonical-component table: `docs/context/notes/design-system.md`, `docs/design/COMPONENTS.md`.
- **Client portal CSS.** Edit `src/components/client-portal/css-src/*.css`, then run
  `node scripts/cp-css.mjs` to regenerate `css/` (scoped under `.cp`). Never edit `css/`.
  `portal-css.ts` lists the cascade order.
- **Component homes.** One greeting card (`DashHero`), one section card (`DashSection`), one
  chip style (`IconChip`), one button set (`ui/button-variants.ts`). Never fork a primitive.
- **Reuse first, one page per feature.** Before writing a component, helper or route, search for
  an existing one and extend it. A feature has one page component for every role; the role and
  the repository's `AuthContext` decide what is shown or editable, never a second copy of the
  page for clients. Slow work (Excel, PDF, docx, outbound email) belongs in an Inngest job in
  `src/jobs/`, not inside the request. The project enables the `ponytail` plugin (reuse-first
  coding; `/ponytail-audit`, `/ponytail-review`) and the `codebase-cleanup` plugin (dead code
  and duplication removal on its own `cleanup/` branch) in `.claude/settings.json`.
- **Large views.** A big page keeps its JSX in the original file; state moves to a `use*` hook
  and closure render helpers to `create*`/`render*` factories in a sibling folder (for example
  `src/views/incorporation/milestone-form/`), so the rendered tree does not change.
- **Fonts and imports.** Roboto for UI and Roboto Mono for identifiers (VCFO Spectrum rule R-28, `app/layout.tsx`, `docs/design/design-tokens.json`).
  `@/` maps to `src/`; `scripts/` and `e2e/` sit outside the `tsconfig` include list.

## Where the context lives

- `docs/context/STATE.md` — what is verified and deployed, what is deferred.
- `docs/context/HOW-TO-BUILD.md` — recipes (page, route, repository, migration, job, UI) and a "Where is X?" table.
- `docs/context/notes/*.md` — gotchas per area (ask-memory, aws, checklist-workflow, compliance,
  data-access, demo-data, design-system, email, incorporation-docs, lead-ui, notifications, sharepoint,
  receivables, shell-ui, tooling). Append when something costs more than a minute.
- `docs/context/AWS-DEPLOY.md` and `infra/README.md` — the deploy runbook.
- `docs/specs/` — specs still in progress; finished specs are in git history. `docs/QUESTIONS.md`
  lists the client portal v7 decisions the owner may still want to change.

## Branches and folders

- `main` is the only working copy. It matches `origin/main` and is what runs on App Runner.
  Do not create extra checkouts in `~/Documents`. If you need a worktree, put it under
  `.claude/worktrees/` and remove it when the work is merged.
- Unfinished work lives on local branches (for example `feature/onboarding-agent`,
  `audit/fixes-2026-12-01`, `loop/ask-m*`, `wip/*`). `wip/local-2026-12-07` holds edits that were
  on `main` but never committed (receivables month moves, always-CC, Tally connector config).
  List them with `git branch --sort=-committerdate`.
- `docs/archive/` holds old one-off briefs and reports. Read them only when a doc links to them.
- `docs/reference/` holds source spreadsheets (MCA SPICe+ fields and requirements).
- `docs/research_notes/` holds research the specs cite.

## How to work with the owner

These rules come from the project skills in `.claude/skills/` (research-first, taste-keeper,
design-rules, loop-engineer).

- Before you build a new feature, integration, screen or tool choice, use the `research-first`
  skill. Find who already built it and how real apps solved the UI. Skip only if the owner says
  "skip research".
- Use the `taste-keeper` skill. Read `TASTE.md` and `~/.claude/TASTE.md`. Say the owner's taste back
  in 3 lines before you build. Turn corrections into rules.
- For UI, use `frontend-design` for direction and `ui-ux-pro-max` for data. Run `design-rules`
  before you show anything.
- Back claims with evidence: a link for every repo or app, command output for "it works", and a
  screenshot for UI.
- Work in small loops: build a small piece, verify it, compare it with the references, fix, repeat.
  For long builds, use `loop-engineer` (state in `loop/`).
- If two fixes in a row fail, stop and suggest a fresh start with a better prompt.
- Write simple English (ASD-STE100): 20 words or fewer per sentence, active voice.
- When the owner asks "is it done" or "what is left", answer with one table: done, left, blocked,
  needed from the owner, time estimate, deployed or not. "Built" and "deployed" are different.
- When the owner says "continue", work until the task is done. Stop only for a secret, a payment,
  a deploy approval or a destructive command.
- Give the cost before you choose a paid tool or service. Show the free option first.

## Next steps / known issues

- Deployed 11 Dec 2026 by the new auto-deploy: `main` at 03033527 (taste sweep #124 #125, CIN first 1a44749e, access
  control #126). A push to `main` runs CI, then `.github/workflows/deploy.yml` builds, pushes `:latest` and `:<sha>`, and
  waits for App Runner (run 48760491245, App Runner done 15:44 IST). RDS on 0085 in both databases (0084 and 0085 were
  applied without a snapshot; the last one is `vcfo-suite-db-before-taste-sweep-2026-12-11`). Rollback image
  `vcfo-suite:rollback-before-taste-sweep` (343fcf06). Since 11 Dec the deploy also runs migrations: when a commit adds
  one, it snapshots RDS (`vcfo-suite-db-before-deploy-*`), migrates `vcfo` and `vcfo_demo`, then releases the code
  (`scripts/deploy-migrate.ts`, `infra/README.md` "Every later deploy"). Ship drops and renames a release after the code
  stops using them.
- Deployed 10 Dec 2026 (evening): `main` at 343fcf06 (audit fixes: CI gate #110, invite is T4 #113, portal agent security
  #114 #120 #121, forced password change #119; also #116-#118). RDS on 0082 in both databases; snapshot
  `vcfo-suite-db-before-audit-fixes-2026-12-10`; rollback image `vcfo-suite:9f6236f7`. The live-browser reaper EventBridge
  timer is on (`live_browser_reaper_cron_enabled`, applied with -target). The broker itself is still not deployed.
- Deployed 10 Dec 2026: `main` at 77054ac (client onboarding, via 885113da). RDS on 0081 in both databases; snapshot
  `vcfo-suite-db-before-onboarding-2026-12-09`; rollback image `vcfo-suite:rollback-before-onboarding`. `CLIENT_MESSAGES` is
  unset, so nothing reaches a client address. WebPT India loaded with `npm run onboarding:load:prod` (Compliances from
  Apr 2026, tracker, 360 proofs); its 3 evidence conflicts and 3 errors wait for review on its onboarding page, then Mark
  live. See `docs/context/notes/onboarding.md`.
- Deployed 4 Dec 2026 (later): `main` at f4eb8263, via 3f719f25 and 86a058c4. The Ask agent runs inline when Inngest
  is missing (production has no Inngest keys); runs read the last 20 turns; Copy on own messages; the panel header is New
  chat, Dock, Full screen (the full page) and Close, with one Attach menu. No migration. Rollback `vcfo-suite:86a058c4`.
- Deployed 4 Dec 2026: `main` at e13803b9 (Ask VCFO treats masked email tokens as real values; admins read a SharePoint
  client folder before the client exists; new `users.invite` card creates a missing manager, lead or admin with the
  People page's temporary password; it was T4 and so never reached the agent until the Ask reliability
  fixes moved it to T2, Dec 2026). No migration. Rollback image `vcfo-suite:rollback-c7f80533`. Not tested.
- Deployed 1 Dec 2026: `main` at 4d4e3efe (PR #78, MIS team access). RDS on 0076 in both databases; snapshot
  `vcfo-suite-db-before-4d4e3efe-2026-11-30`; rollback image `vcfo-suite:rollback-839cd735`. Two staff are on the live MIS
  team; a third has no account yet (invite from Firm people, then `npm run mis:team -- add`). Not yet tried signed in.
- Deployed 30 Nov 2026: `main` at 839cd735 (PR #77, MIS and profitability at `/app/manager/mis`). RDS on 0075 in both
  databases; snapshot `vcfo-suite-db-before-839cd735-2026-11-30`; rollback image `vcfo-suite:rollback-0f632537`.
  No new env vars; `ASK_KILL_PATHS=mis_notes` turns the AI notes off. Not yet tried signed in; see `docs/context/notes/mis.md`.
- Deployed 2 Dec 2026: `main` at cd15084e (PR #87 "Ask VCFO general assistant": agent-first Ask for every staff role, plan and batch cards,
  Settings > Connections, web search, Zoho MCP, Tally outstanding; also brings the MIS and GST/MCA lookups PRs). RDS on 0077 in both
  databases; snapshot `vcfo-suite-db-before-ask-general-2026-12-02`; rollback image `vcfo-suite:4d4e3efe`. `ASK_AGENT_LOOP_ENABLED=true`
  is set on App Runner and in `infra/app.tf`. Not yet set: `WEB_SEARCH_API_KEY` and the Zoho keys. Report: `loop/TRACK-F.md`.
- Deployed 29 Nov 2026: `main` at dcdef994 (Ask VCFO memory and Teach page, answer cards, Open as page, agent loop,
  20 connector read tools, agent commands and approvals inbox). RDS on 0074 in both databases; snapshot
  `vcfo-suite-db-before-dcdef994-2026-11-29`; rollback image `vcfo-suite:eaf9e706`. `ASK_AGENT_LOOP_ENABLED` and
  `OUTLOOK_MAIL_READ_ENABLED` are unset, so the agent loop and mail tools are off. Not yet tried on live services;
  see `docs/context/notes/ask-memory.md`, `ask-agent.md` and `ask-connectors.md`.
- Deployed 28 Nov 2026: `main` at eaf9e706 (PR #74 "Tweaks": Ask fill everything, Accept all and fill, client
  Calendar tab, step rail ticks follow Done, no checkbox-like field mark). No migration; RDS stays on 0073.
  Rollback image `vcfo-suite:28b3e04d`. Fill everything is not yet tried on a live SharePoint folder.
- Deployed 27 Nov 2026: `main` at 28b3e04d (card agents: card robots, Before I fill, GSTZen GST returns,
  the live portal browser, Settings > Agents). RDS on 0073 in both databases; snapshot
  `vcfo-suite-db-before-28b3e04d-2026-11-27-22-32`; rollback image `vcfo-suite:c54ceeb5`. Every agent is off
  until configured and switched on in Settings > Agents; the go-live steps are in `docs/context/STATE.md`, "Card agents".
- Deployed 26 Nov 2026: `main` at c54ceeb5 (Ask reads every document: app documents, board resolution, MOA, emails, scans; Fill with drafts, Tally T1, Zoho hub, GST registration, demo logins for
  every role in the separate `vcfo_demo` database, see `docs/context/notes/demo-data.md`); RDS on 0072 (both databases).
  After any new migration run `npm run db:migrate-demo:prod` too. Zoho needs `ZOHO_CLIENT_ID` and the secret
  `vcfo/zoho-client-secret`; GST live portal waits for the CS opinion.
- SharePoint client folders (`docs/context/notes/sharepoint.md`) are live (24 Nov 2026, RDS on 0068, image
  8baa1acb, site and `SteadFast/Clients` path set on App Runner). People reconnect Microsoft 365 once; the
  first real fetch is still to be tried.
- Receivables on `main` (18–19 Nov 2026): migrations `0060` to `0065` are applied on RDS. `0066_receivables_team`
  (additive, the Team section) must be applied on RDS before the build that holds it is deployed.
- Receivables v2 (`docs/specs/receivables/V2.md`, branch `feature/receivables-v2`) needs migrations
  `0058_receivables_v2` (additive, with a client backfill) and `0059_drop_bank_credits` (drops
  `bank_credits`; it cannot be undone, so snapshot first) on RDS before deploy. Set `DOUBLETICK_*`,
  and leave `RECEIVABLES_EXTERNAL` unset. Build report: `docs/specs/receivables/V2-BUILD-REPORT.md`.
- Receivables sheet editors (`docs/specs/receivables/SUMMIT-GO-LIVE.md`) need migration
  `0057_receivables_sheet_editors` on RDS before deploy; then `npm run receivables:provision-summit`
  creates the Summit sheet, its two staff logins and the October and November 2026 invoices.
- The statutory calendar import (`docs/context/STATE.md`, "Statutory calendar import") needs
  migration `0055_statutory_calendars` on RDS before deploy.
- Board meetings (`docs/specs/board-meetings/PLAN.md`) need migration `0034_board_meetings` on RDS
  before deploy, and each lead must reconnect Outlook once (new `Calendars.ReadWrite` scope) for
  the notice to carry a Teams link.

- `npm run lint` has 0 errors (10 Dec 2026) and about 660 warnings. CI (`.github/workflows/ci.yml`) runs typecheck, lint and tests on every pull request.
- `CREDENTIALS_ENCRYPTION_KEY` is set on App Runner from the secret `vcfo-suite/CREDENTIALS_ENCRYPTION_KEY`
  (checked 10 Dec 2026, a valid 32-byte key). Never change it without re-encrypting stored credentials.
- Role checks in repositories must use the helpers in `src/lib/auth.ts` (`isFirmWideAdmin`,
  `isAdminOrManager`); hand-written `role === 'admin'` checks dropped `super_admin` in seven
  places until 2026-10-22. Portal repositories (`client-*`, `knowledge-bank`, `profiles`) still
  lack cross-tenant tests.
- Checked 10 Dec 2026: the main database has no demo or `@vcfo.local` accounts, and `vcfo_demo` uses no seed
  password. But 13 of 14 password accounts on production (staff and clients) still use the shared temporary
  password from `src/views/admin/firm-people/types.ts`. Since 10 Dec 2026 (#119, migration 0082) they
  must change it at the next sign-in; see `docs/context/STATE.md`, "Forced password change". Deployed.
- `docs/STATUS.md` holds the prioritised list of deeper refactors not yet done.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
