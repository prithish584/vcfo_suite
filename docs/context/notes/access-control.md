# Access control notes

The design is in `docs/specs/access-control/PLAN.md`.

## Before deploy

- Apply migration `0085_access_control` on RDS in both databases (`vcfo` and `vcfo_demo`).
- Until it runs, the guard query fails because the new columns are missing.
- A merge to `main` deploys by itself (`.github/workflows/deploy.yml`), and the deploy does not
  run migrations. Run 0085 on RDS before this branch is merged.
- The three system roles are created on first use (`ensureSystemRoles`). No seed step.
- `next.config.mjs` raises `experimental.proxyClientMaxBodySize`. The proxy now runs on API
  calls, and Next would otherwise cut request bodies at 10 MB.

- Roles plus adds migration `0086_roles_plus` (additive). Apply it on RDS in both databases
  before merging that branch.

## Adding a module

1. Add it to `ACCESS_MODULES` in `src/lib/access/catalog.ts`, with pages and API rules.
2. Set its defaults per level. System roles that exist already do not change by themselves.
   Tick the new box in Firm settings, or the module stays hidden from them.
3. `src/lib/access/access.test.ts` walks `app/api` and fails if a rule names a missing key.

## Known limits

- Profitability is a browser-only limit. The MIS month payload still holds the figures.
- Salaries are locked on the server: `GET /api/mis/books/:id` drops splits, and the
  salaries export needs `mis_salaries.view`.
- After a change, the person's sidebar updates within 30 seconds or on window focus.
- The client limit works through the engagement scope. Data not tied to an engagement (MIS books,
  receivables, and repositories with their own scoping) is not narrowed by it.
- Approval covers changes to a person only. Role edits apply at once.
- With no active super admin, a firm admin's change waits with nobody to approve it.
- View as covers staff only, not clients. GET handlers that write housekeeping rows still run
  while viewing; their audit rows name the admin.
- A manager as lead: only the step submit and client-fill request accept a manager as lead.
  Other lead-only checks (`role === 'intern'`) still need the project lead role.
