# Track B: M2 backend (items 2.1 to 2.5)

Branch `loop/ask-m2`, built by an unattended cloud agent on 1 Dec 2026. Items 2.6 and 2.7 were left
out on purpose; they wait for the plan card on another branch. `loop/fix_plan.json` was not edited, so
the owner or the evaluator sets `passes` there.

## Environment and gate

- No Docker daemon and no pgvector package in the container, so no Postgres was started and
  `npm run db:migrate` was not run. The test suite does not need a database: the two database test
  files skip themselves without `DATABASE_URL` (`Test Files 783 passed | 2 skipped`).
- The gate `npm run check` (typecheck, lint, vitest) was run in full before every commit and was
  green each time: 0 type errors, 0 lint errors, 608 lint warnings (the same count as before 2.1),
  and every test passing.

## Items

| Item | Done | Commit | Gate | Migration |
|---|---|---|---|---|
| 2.1 Remove ONE_AT_A_TIME and the single-client lock on agent runs | yes | `16af495` (amends the WIP commit) | green, 7973 tests | none |
| 2.2 Many-client changeset, access checked per row | yes | `85f8a71` | green, 7984 tests | none |
| 2.3 `clients.createProjectWithClient` (T2) | yes | `95e1273` | green, 7998 tests | none |
| 2.4 `fill.start` (T2) | yes | `1a780bb` | green, 8005 tests | none |
| 2.5 Offer `sharepoint.fetch` and `agents.*` to the agent | yes | `3edf4f3` | green, 8008 tests | none |

### 2.1
- I reviewed the WIP commit and kept it. Each action call of a turn now runs, each card it makes is
  kept (`pending.also` and `pending.next`), and the run waits on the cards one after another. The
  model reads every decision of the turn together. `agentDecided` reads a card that was decided while
  the run waited on another one, and Cancel expires every card still waiting.
- I added two things. First, the job's pause cap is now twice the turn cap, because one turn can
  make several cards (`src/jobs/ask-run.ts`). Second, three tests: two cards from one turn through
  the real job handler; a second card decided early; and Cancel expiring both cards.
- `lockAskRun` stays for the fill, drop and do paths. The agent run still records the client on
  screen with `lockAskRun` in `startAgentRun` and `runInlineAgent`, but only as context for project
  notes. The tools no longer lock the run to its first client.

### 2.2
- A card with `engagementId` null holds rows for many clients. Each row names its own client in
  `target.engagementId`. Approve and undo look up that client for the person who clicks, once per
  client. A row for a client outside their scope fails with "That client is not available to you",
  and the other rows still apply. The audit log gets one line per client.
- A card made for one client works as before. Its rows are not compared one by one, because a row's
  id can be a slug or a legacy app id. The repository already checked the card's own client when
  the card was read.
- The agent puts all of one turn's T2 changes on one card (`appendAskChangesetRows`). When a row for
  another client joins, the card becomes a many-client card. The repository checks the new client
  before it adds any row. A T3 card names its own recipients, so it always gets a card of its own.
  `AgentTool.run` takes an optional `{ turn }` so the tools know where a turn begins.

### 2.3
- I added a new action area, `src/lib/actions/clients/`, with one entry in the registry. The card's
  value is the client's email, and the person can edit it on the card (it is added to
  `VALUE_EDIT_ACTIONS`). The welcome email is off unless the card says it goes. The one-time
  password is random and is never stored or shown.
- The card is held when the company is already a client, when no lead or manager is named, or when
  an Indian subsidiary has no parent relationship. Admins and managers name the lead and manager by
  name, email or id; the action looks them up with the same pickers the form uses.
- `createProjectWithClient`, `createClientProfile` and `createEngagement` take
  `{ origin: 'ask_card' }`. Only that origin lets a project lead create a client
  (`mayCreateProject` in `src/lib/projects/create-project-scope.ts`). The lead then leads the
  project, under the manager they report to.
- Not done, unlike the Create project form: no team-assignment emails and no WhatsApp welcome are
  sent. The form route still does both.

### 2.4
- `src/lib/actions/fill/start.ts` (`fill.start`, T2, Auto by default). If an open card in this chat
  holds that client's values, accepting fills from it with `startFill` (fill everything). If not,
  the files are missing, so it calls `startFetchThenFill` to read the SharePoint folder first. A
  refused fill or a folder that cannot be read comes back as the row's reason.

### 2.5
- `NOT_FOR_AGENT` is removed. `sharepoint.fetch` runs at once (T1; the drop puts its values on
  cards). `agents.start` and `agents.cancel` go through their own cards, and the other agent
  controls run directly as before. T4 is still never offered. One new limit: a run cannot pause,
  resume or stop itself (`ask:<own run id>`).

## Shared files touched

These files are shared with other tracks: `src/lib/actions/registry.ts` (two lines: `clients` and
`fill`), `src/lib/ask/agent/{loop,tools,types,run,inline,cancel}.ts`, `src/jobs/ask-run.ts`,
`src/lib/ask/changeset/{apply,types}.ts`, `src/db/repositories/ask-changesets.ts`,
`src/db/repositories/profiles.ts` (the `createClientProfile` guard only),
`src/db/repositories/engagements/{client-provisioning,write}.ts` and
`src/lib/projects/create-project-scope.ts`. I edited no other track's files and did not reorganise
any file.

## Migrations

None.

## Needs the owner

1. Choose whether a new client created from chat should also send the team-assignment emails and the
   WhatsApp welcome, as the Create project form does. They are off for now.
2. With the welcome email off, the client has no password they know. Someone has to resend the
   welcome from the project, or the client uses a password reset. Confirm this is the behaviour you
   want.
3. `clients.createProjectWithClient` defaults to a foreign subsidiary when the model names no type.
   The card shows the type before anyone accepts it.
4. The per-row duplicate check only sees clients in the person's own scope. A project lead could
   prepare a client that already exists under another team; the email check at create time still
   refuses an email that is already registered.
5. Items 2.6 (batch card UI) and 2.7 (mock e2e) are still to do on top of the plan card. The UI
   should group a many-client card's rows by `target.engagementId`.
6. Nothing was tried against a real database or the browser in this run.
