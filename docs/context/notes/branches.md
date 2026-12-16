# Branches

A company (engagement) has branches. Each branch is in one state. Filings that change by state run
once per state; a few run per branch. Built Dec 2026 as "branches by Farhath".

## Keys

One key names who a filing belongs to. The same key is used in `compliance_instances.branch_key`,
`branch_scope.scope_key` and `branch_registrations.scope_key`.

- `''`: the company itself (and its head office and the head office's state).
- `st:XX`: a state's own copy, `XX` being the code in `src/data/state-rules.ts`.
- `br:<uuid>`: a branch's own copy.

Helpers: `src/lib/branches/keys.ts`.

## Levels

- State level (`STATE_LEVEL_OBLIGATIONS`): `gst-gstr-1`, `gst-gstr-3b`, `gst-gstr-9`, `gst-gstr-9c`,
  `pt-monthly`, `pt-annual`, `lwf-annual`. Each state other than the head office's gets a copy.
- Branch level (`BRANCH_LEVEL_OBLIGATIONS`): `labour-registers`, `labour-holiday-list`. Each branch
  other than the head office gets a copy.
- Everything else (MCA, income tax, TDS, PF, ESI) stays with the company, because the PAN is the same.

The head office and its state never get a copy: they use the company's own profile. With no head
office marked, no branch filings are made.

## Defaults and scope

`branchScopeUnits` (`src/lib/branches/scope.ts`) works out each unit's lines:

- GST filings follow whether the company files them.
- PT follows the state's rule (`rule.pt`) and passes the state's due day.
- LWF follows `rule.lwf`.
- Branch-level filings follow the company and need staff not 0.

A `branch_scope` row turns a line on (`include`) or off (`exclude`). Setting it back to the default
deletes the row.

## Generation

`generateComplianceInstances` runs once for the company, then once per unit through
`branchRuns` / `branchRunRows` (`src/lib/branches/generate.ts`). Each run starts on the later of
the company's date and the unit's first opening day, starts GST and PT on the registration date
when one is held or applied, and cuts periods after the unit closed. Reconcile keys include
`branch_key`, so a state's copy never replaces the company's period.

## Status

`src/lib/branches/rollup.ts` counts each branch's own filings plus its state's (unless its state is
the head office's). Worst health wins: overdue, due soon, on track, none.

## Access

`src/db/repositories/branches.ts`. Staff who reach the client read. Admins and managers write
(not from chat). A project lead sends a request through the route. Clients have no access to the
tab; they see the place of each filing in the portal.

## Gotchas

- `src/data/state-rules.ts` is from memory of the state acts (Dec 2026). A CA must check it before
  go-live.
- A branch with filed periods cannot be removed; close it instead.
