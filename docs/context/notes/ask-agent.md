# Ask VCFO agent loop (Phase 2)

Built 29 Nov 2026 on `feat/ask-memory`. Not deployed. Off unless `ASK_AGENT_LOOP_ENABLED=true`.
The plan is `docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md`, "Phase 2. The real agent loop", and
MASTER-PLAN layers 3 and 4. No migration: `ask_runs` already had `kind`, `turns` and `state`.

## What it does

```
chat message
  -> cheap paths (suggestion, memory, templates, saved answer, router, metric, topic)
  -> do_work: action picker, then data router            (unchanged)
       \-> neither settled it, flag on  -> agent run
  -> project_status / ops_query worded as several steps, flag on -> agent run
agent run (Inngest `ask-run`)
  turns -> a T2/T3 action prepares a card -> run waits (step.waitForEvent)
        -> person decides the card -> decide route sends ask/agent.decided -> run carries on
        -> no decision in ASK_AGENT_APPROVAL_HOURS -> run cancelled, card expired
  -> closing answer written into the conversation
```

## Where the code is

| Part | File |
|---|---|
| The loop (pure apart from the provider and the tools) | `src/lib/ask/agent/loop.ts` |
| Tools: read records (with the connector reads of `docs/context/notes/ask-connectors.md`, less `checkGstin`), registry actions, `memory_search`, `memory_propose` | `src/lib/ask/agent/tools.ts` |
| System prompt with the taught rules | `src/lib/ask/agent/prompt.ts` |
| Closing answer: `render_answer`, blocks, citation and date checks | `src/lib/ask/agent/answer.ts` |
| Start, one segment, decided, timed out, failed | `src/lib/ask/agent/run.ts` |
| The decide route's wake-up event | `src/lib/ask/agent/notify.ts` |
| Which messages go to the agent | `src/lib/ask/agent/route.ts` (`isOpenMultiStep`) |
| The job | `src/jobs/ask-run.ts` (registered in `app/api/inngest/route.ts`) |
| Hand-off in the chat | `src/lib/ask/pipeline.ts`, `handToAgent` |

## Settings

| Variable | Default | What it does |
|---|---|---|
| `ASK_AGENT_LOOP_ENABLED` | off | Turns the loop on. Off, the chat is byte for byte as before. |
| `ASK_RUN_MAX_TURNS` | 40 | Model turns per run, counted across pauses. |
| `ASK_RUN_MAX_TOKENS` | 600000 | Input plus output tokens per run, across every step (`ask_runs.budget_tokens`). |
| `ASK_AGENT_APPROVAL_HOURS` | 24 | How long a run waits for a card; the card expires at the same time. |
| `ASK_VCFO_MODEL_AGENT` / `ASK_VCFO_BEDROCK_MODEL_AGENT` | Sonnet 5.5 | The model (`models.agent`). |
| `ASK_KILL_PATHS=agent_run` | | Stops new runs at once. |

## Rules that hold

- Staff only, client data on, no attachments. A client gets no run and no tools.
- Tools come from the registry, filtered in code by role, by tier (T4 never) and by
  `ASK_KILL_TIERS`. `sharepoint.*` is left out: a fetch starts its own drop.
- T0 and T1 run at once (as on the fixed path). T2 and T3 only prepare a card through the action's
  own `preview`, saved with `createAskChangeset` and the run id. Nothing is applied until a person
  clicks Accept on the card, which runs the usual `decideChangeset` with its hash and rechecks.
- `do_users_invite` (`src/lib/actions/users/invite.ts`, firm admins only) prepares a card that adds a
  manager, project lead or firm admin through the People page's own repository functions, with the
  same temporary password and no email. When the email already has an account, the action's
  `instead` hook answers with that account's role and no card is made, so the model names them on the
  project (`clients.createProjectWithClient` matches the lead and manager by email).
- A run works on one client. The first card locks the run (`lockAskRun`); a later call for another
  client is refused back to the model.
- Every model call goes through `createRunContext`: masking, the run's token budget, the daily
  budget and the rate limit. Spend is recorded under the path `agent_run`.
- `memory_search` reads `listMemoriesForPrompt`, so only approved, switched-on rows the person may
  read. `memory_propose` writes scope `firm` or `project` only, so its row is always `proposed`; a
  personal note (which approves at once) is never written by the agent. Its source is `agent`, which
  the Teach page shows as "Proposed by an agent" (`ask_memories.source` is plain text, so no
  migration). Memory text never decides which tool runs.
- The closing answer goes through the answer path's checks. The model closes with `render_answer`
  (the same tool as `generate.ts`, with the staff templates in the cached prompt); its compact blocks
  are filled by `hydrateBlocks` from this run's own read tool results, read back from the saved loop
  messages, and `validateAnswer` checks schema, citations (only the run's read tools), dates (only
  dates in the run's read results; an action's result does not count) and step ids. A rejected answer
  goes back to the model once with the reasons. A plain-text close, or a twice-rejected line, gets the
  same check; failing it, the chat says a safe line (`UNCHECKED_CLOSE_COPY`). With no model blocks,
  the last read result that has a template becomes the card, as `withToolCard` does.
- The run's state (`ask_runs.state`) holds the message history, masked like every trace. The panel
  poll (`GET /api/ask/runs/:id`) reads only the progress keys from it.

## Gotchas

- The panel polls while the run is `running`. When a person decides an agent card, the decide route
  returns `agentRunId` on the view (only for the run's owner, from `notifyAgentDecision`), and
  `AskChangesetCard` calls the panel's `resumeRun`, which restarts the same `useAskRun` poll. The
  run still reads `waiting_approval` until the job picks the decision up, so the poll treats that
  status as working while the run's `answerMessageId` is still the card's message (up to 60 s,
  `RESUME_WAIT_MS`). A second card writes a new message, and the poll settles and reloads the thread.
- A result cut at `TOOL_RESULT_MAX` cannot be parsed, so it draws no block; its dates still count.
- An Inngest step retried after a crash runs the segment again from the last saved state, so a card
  prepared just before the crash can be prepared twice. Retries are 1.
- Without Inngest (no dev server, no event key; production until the keys are added) the run goes on
  inside the web server (`queueAgentRun` → `runAgentInline`), one at a time per person
  (`src/lib/ask/inline-queue.ts`). App Runner slows work that no request waits on and may restart the
  instance, so a whole-folder read there reads the 60 most useful files (`INLINE_FETCH_MAX_FILES`), and
  an agent run silent for 30 minutes is marked failed with a chat line when it is next read
  (`src/lib/ask/stale-run.ts`).
- Restarts under an inline drop (13 Dec 2026, after a 63-file WebPT India read restarted production). An
  inline drop beats every 30 s (`startHeartbeat`, `touchInlineAskRun`, which also sets `state.inline`), reads
  one file at a time (`INLINE_READ_PARALLEL`) and marks the file it is reading (`DropFile.reading`). Two silent
  minutes (`STALE_INLINE_MS`) mean the server stopped. The next poll claims the run once
  (`claimStaleAskRun`), and `recoverStaleDrop` leaves out the file it stopped on. It carries on from the next
  file up to twice (`MAX_INLINE_RESUMES`), then puts what was read on a card: "I read 17 of 63 files before
  the work stopped". An Inngest drop silent for 30 minutes gets the card at once. The panel keeps checking
  every 10 s through 502s for up to 15 minutes (`runLostContact`), so it sees the recovery without a reload.
- pdf.js keeps every page it touched, with its decoded scan images, until the document's `loadingTask` is
  destroyed, and `inspectPages(proxy)` never releases pages. `pdf-pages.ts` and `ingest/` now destroy each
  document and inspect a separate copy of the bytes, which unpdf releases page by page.
- `isOpenMultiStep` is a short list of phrases ("for each", "compare", "and then", "check ... and
  draft"). It sends little on purpose; widen it only with evals.
- The pipeline's answer path still builds its own read tool list; the agent builds its own from
  the same records. Moving the answer path onto `buildAgentTools`'s read part is left to do.
- Tests: `src/lib/ask/agent/*.test.ts` and `src/jobs/ask-run.test.ts` run the real handler and loop
  with in-memory repositories, a scripted model and a fake step. The re-poll is covered by
  `src/components/ask/__tests__/ask-chat-run.test.tsx` ("an agent run paused on a card") and
  `AskChangesetCard.test.tsx`.

## Left to do

- Moving the answer path onto `buildAgentTools`'s read part (see above).
- The crash-retry double card (see above).
- Widening `isOpenMultiStep`, with evals.
- A live run against Inngest dev and a real model; everything so far is mock mode.

## Phase 4: one chat commands every agent

Spec: `docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md` Phase 4; to-do, choices and log in
`docs/specs/ask-vcfo/phase4/` (`fix_plan.md`, `DECISIONS.md`, `PROGRESS.md`).

- **One run contract** (`src/lib/agent-runs/`): `contract.ts` (seven statuses, `AgentRunView`, ids
  `<kind>:<uuid>`, the per-kind control matrix), `adapters.ts`, `runs.ts` (`listAgentRunViews`,
  `getAgentRunView`, each through its own table's repository), `controls.ts` (`agentRunControls`:
  start, status, pause, resume, cancel, each through the kind's own path).
- **Chat actions** (`src/lib/actions/agents/`): `agents.list` and `agents.status` (T0), `agents.pause`
  and `agents.resume` (T1, run at once), `agents.start` and `agents.cancel` (T2, on a review card).
  The picker (`src/lib/ask/do/pick-action.ts`, area `agents.`) copies only the company and the agent's
  name; `chat.ts` finds the task (`pickSpecialist`) and the run (`matchRuns`). `before-start.ts` reads
  the Before I fill list on the server; the answer shows it as a `checklist` block and the card holds
  while a required item is missing. A live session needs "with login <label>" in the request (G14).
- **Reads in chat**: `listAgentRuns` and `listApprovalsInbox` (`src/lib/ask/tools/connectors/agents.ts`,
  last in `CONNECTOR_TOOLS`). "What is running?" and "what needs my approval?" are `template_local`
  questions: no model call.
- **The agentRun block** is drawn from the run's view (`src/lib/ask/templates/from-agent-runs.ts`) with
  `runId` and its allowed controls. Its buttons (`AgentRunControls.tsx`) post to
  `POST /api/agent-runs/[id]/control`, which runs the `agents.*` action; Stop asks first.
- **The agent loop never gets `agents.*`** (`NOT_FOR_AGENT` in `src/lib/ask/agent/tools.ts`): a run does not
  start or stop another run.
- Gotchas: the agents area loads the controls and `assistProfileFor` on first use, because both reach
  Auth.js and the registry must load without it in tests. Never pass an agent's name to `Tag` as a
  string: "GSTR-3B Agent" becomes the area pill "GST". The live Stop route and the controls share
  `src/lib/live-browser/stop.ts`.
- Tests: `src/lib/actions/agents/*.test.ts`, `src/lib/agent-runs/control-route.test.ts`,
  `src/lib/ask/templates/from-agent-runs.test.ts`, `AgentRunBlock.test.tsx`, and the mock-mode end to end
  `src/lib/agent-runs/e2e-mock.test.ts` (start from chat, Before I fill, accept, listed, "what is
  running?", pause, resume, cancel; guards checked). No Playwright run: the picker needs a real model.
- Left to do: a live run against the mock portal with the broker, Inngest dev and a real model; a
  per-kind step list on `AgentRunView` (the block shows no steps for a real run yet).

