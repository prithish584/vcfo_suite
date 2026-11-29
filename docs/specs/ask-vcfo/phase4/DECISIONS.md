# Phase 4 decisions

Each entry: the choice, the reason, and how to undo it. Only this file decides; when a lane disagrees
with another lane, it writes here and stops on that point.

## C1 and C2 (lane C): the approval inbox

- **Before I fill is read from the browser, not the server.** The lists exist only in localStorage
  (`beforeFillStorageKey`, "Save and come back"), so the repository cannot list them. The control room
  card reads them (`readSavedBeforeFill`, `beforeFillApprovals` in `src/lib/approvals/before-fill.ts`)
  and drops a list older than 14 days or one whose task has run on that engagement since it was saved.
  The chat block therefore carries no Before I fill items. Undo: store the lists server-side (D1 may
  do so when `agents.start` shows the card) and add a source in `approvals-inbox.ts`.
- **Step approvals join the inbox for managers and admins only**, through the Approvals page's own rule
  (`listPendingApprovals`), not a copy. A lead cannot approve a step, so a lead does not see them.
  Undo: drop the `isAdminOrManager` check in `stepItems`.
- **Staff see only staff-audience OTP requests.** A client-audience request is the client's turn; the
  client sees it in their own inbox. Undo: drop the audience condition in `staffOtpItems`.
- **With `assistCertifierMustDiffer` on, the filer still sees the certifier item** but with
  `actor.you = false`, so it sorts after their own work and names who may act.
- **Order:** items the reader may act on first, then the soonest to lapse, then the longest waiting.

## B1: live browser audit

- **Written in Suite, never by the broker.** The broker already reports every change through the
  signed callback, so the audit is written where the callback, start, stop and reaper change the row
  (`src/lib/live-browser/audit.ts`). `services/live-browser` is unchanged. Undo: remove the
  `auditLiveSession*` calls; the rows are additive.
- **"Once" has two mechanisms.** Start and the single terminal event (cancel or end share the key
  `live_browser:<id>:end`) go through `recordAuditEventOnce` (advisory lock plus a `metadata.dedupeKey`
  check; no migration). Pause, resume and submit-ready repeat legitimately, so they are written only on
  a real transition, and `systemApplySessionEventChange` / `systemEndSession` became compare-and-set on
  status (and gate) so a duplicated broker event sees no transition. Undo: drop the status and gate
  conditions from the two updates.
- **Start is written when the row is created,** before the broker answers, so a start the broker
  refuses reads as start then end (failed). Undo: move the call after the broker's 201.
- **The stop route writes the cancel first, as the person who pressed Stop,** because the broker's own
  end callback usually lands while the stop request is in flight. If the session happened to finish
  in that same instant, the log says cancel rather than done. Undo: write it after `systemEndSession`
  (the actor then becomes the session owner whenever the broker wins).
- **Actor for broker and reaper events is the session owner** (`systemSessionAuditActor`, no
  active-status check, so a switched-off owner's session still logs). Who pressed Pause in the stream
  is not known to Suite; `metadata.source` says `broker`, `reaper` or `suite`.
- **Submit-ready is the `SUBMIT` gate only,** not `PAY`, `DSC` or `EVC`. Add them to
  `liveSessionAuditKinds` if the owner wants every human gate logged.
- **Payload:** `sessionId`, `taskId`, `runId`, `kind`, `status`, `endReason` (terminal only), `source`.
  Never the portal login label, host, egress IP, progress text or any value. `live_browser.*` is not in
  the client-visible allowlist, so clients never see these rows.

## A1 to A3 (lane A): one run contract and controls

- **Kinds use the control room's source words** (`session`, `extension`, `gst`, plus `ask`), so a run
  id `<kind>:<uuid>` is also the control room's item id. Undo: rename in `AGENT_RUN_KINDS`.
- **Status mapping choices.** Live `starting` and GST `draft` are `queued` (not started yet). Live
  `ready` is `waiting_person` (the portal is open and waits for the login). GST `saved` and `checked`
  are `waiting_person` (the certifier checks, the payment and the EVC are a person's). Live `expired`
  and a fill's `stopped` are `cancelled` (ended by a limit or a person, not an error). Ask `over_budget`
  is `failed`. `paused` exists only for live sessions. Undo: edit the four maps in `contract.ts`.
- **An unknown table status reads as `failed`,** not `running` as the control room's bucket does, so no
  control ever acts on a status nobody mapped. The contract test fails when a table gains a status.
  Undo: change the fallback in `toAgentRunStatus`.
- **The control matrix lives in the pure contract** (`KIND_CONTROLS`, `controlBlockedReason`,
  `allowedControls`) so a view or the chat can grey out a control without a server call; the server
  checks it again in `controls.ts`.
- **The chat reads the inbox through a new read tool, `listApprovalsInbox`** (`src/lib/ask/tools/approvals-inbox.ts`),
  and the `approvals` block is drawn from that tool's result by `hydrateInboxApprovals`
  (`src/lib/ask/templates/from-approvals.ts`). The old `listPendingApprovals` path in `rows.ts` stays as it
  is, so stored answers and the local template still work. Undo: do not register the tool; nothing else
  changes.
- **The card sits under the hero on the control room**, not on a new page, so there is no new route and no
  smoke entry. The page passes its runs so a Before I fill list whose task has run drops out; the runs follow
  the page's period filter (a week by default), so a run older than that does not clear a list.
- **A chat run is only its owner's, for every role, firm admins too** (A2). The control room list
  and `getAgentRunView` read `ask_runs` with `profile_id = ctx.userId` (`getOwnAskRun` for one run),
  because the ask-runs rule is that a run is the person's own conversation. Only `kind = 'agent'` runs
  are listed; drops and fills have their own panel. The Agent results page leaves chat runs out (they
  file nothing). A lead with no engagements still sees their own chat runs, so that list now runs one
  query instead of none. Undo: widen `loadOwnAskRuns` in `agent-runs-overview.ts` with `scopeOf`.
- **The control room's item carries `rawStatus`,** and its route set gains `chat` (`ROUTE_LABEL` in
  `agent-run-parts.tsx` says "Chat"). The chat agent's control room id is `ask-vcfo`
  (`ASK_AGENT_TASK_ID`), accepted by the agent filter. Undo: drop the `askRuns` input of
  `buildAgentRunItems`.
- **A refused role is refused before any read** for the three card-agent kinds (`AGENT_RUN_STAFF` in
  `runs.ts`), so the refusal never tells a client whether a run id exists; a run out of scope reads
  as not found (null).

## D3: specialist playbooks

- **A specialist is a catalog task id** (`spice-a`, `gstr-3b`), not a top-level agent (`compliance`).
  Card agents are the same tasks, so one id serves both. `isSpecialistId` checks every id read or
  written; an unknown id reads and stores nothing. Undo: widen `isSpecialistId` to top-level ids.
- **The orchestrator's pick is code.** `startAgentRun` takes an explicit `agentId` (for D1's
  `agents.start`) and otherwise `pickSpecialist(goal)`: exactly one task named by its form or robot
  name, a shorter name inside a longer match gives way ("SPICe+" inside "SPICe+ Part A"); two or none
  gives no specialist. No model call. Undo: drop the `pickSpecialist` fallback in `run.ts`.
- **The playbook sits in the turn block, not the cached block,** under "Your playbook as the <name>",
  so the cached firm prefix stays the same for every run. Undo: move it in `formatMemoriesForPrompt`.
- **Defence in depth:** `listMemoriesForPrompt` also drops in code any agent row whose id is not the
  one asked for, after the SQL scope.
- **`memory_propose` offers scope `agent` only on a specialist run, and always writes the run's own id**;
  the model cannot name another agent. The row stays `proposed`, source `agent`.
- **An admin may add a rule straight into a playbook** (Teach, Rules in use, pick an agent, Add rule;
  `POST /api/ask/admin/memories`, `addAgentRule`). It is approved at once because the admin is the
  reviewer, and marked `manual`. Undo: remove the POST and the form.
- **No playbook in the T3 field resolver** (`src/lib/assist-agents/resolve.ts`): it has no person,
  matches labels only and must stay value-blind; rules would add tokens and risk. Nor in the plain chat
  answer or Do pick-action, which are not runs of a specialist.
- **Teach page fix:** the scope tag now wraps its text in a span, because `Tag` turns a string that
  starts like a registration area ("GSTR-3B Agent", also a company named "GST...") into an area pill
  and drops the name.
- **Live pause and resume reuse the viewer socket's own messages; the broker is not changed** (A3).
  `live-socket.ts` opens a short `watch` socket on `LIVE_BROWSER_URL` (internal) with a token signed
  for the person who pressed the control, sends `{t:'pause'}` or `{t:'resume'}` after the broker's
  hello, and closes once the state shows it. Side effect: the broker records that person as a viewer
  (G23 evidence). Resume does not make an unattended run type: with no viewer the broker holds the
  fill again (G12, G20), and the reply says so. Who may pause or resume: the same rule as Stop
  (`assertSessionOwner`: the starter, or an admin or manager in scope). Undo: add a signed
  `POST /sessions/:id/control` to the broker and swap `liveSend`.
- **Live cancel repeats the Stop route's three steps** (audit cancel, broker stop, `systemEndSession`
  with its audit) in `controls.ts` `stopLiveSession`, because the route belongs to lane B. Lane B or
  the integrator may make the route call `agentRunControls.cancel` so there is one copy. Undo: delete
  `stopLiveSession` and call the route's code.
- **Extension runs are status only.** They run in the person's own browser; Suite cannot stop them,
  so start, pause, resume and cancel are refused with the reason. **GST runs** start and cancel
  through the card's own paths (`startReturnRun`, `runReturnAction` cancel); pause and resume are
  refused because nothing runs between button presses. **Ask runs** start through the chat's
  `startAgentRun`; pause and resume are refused (the run already waits at every card).
- **Ask cancel** (`cancelAgentRunByPerson`): owner only; the row moves to `cancelled` with a status
  compare-and-set (`cancelAskRun`), the waiting card expires, the chat says "I stopped this request
  as you asked", and `ask/agent.cancelled` is sent; the job's `cancelOn` (matched on `data.runId`)
  stops the Inngest run at its next step, including while it waits for a card. `updateAskRun` now
  never writes over a cancelled run, and `agentSegment` re-reads the row after the model turns: a
  step that was working when the person cancelled writes nothing and expires a card it just made.
  Undo: drop `cancelOn`, the `ne(status, 'cancelled')` condition and the re-read in `agentSegment`.

## D1: agents from the chat

- **Tiers.** `agents.list` and `agents.status` are T0 (reads). `agents.pause` and `agents.resume` are T1:
  reversible at once, no business data, and resume still fills only while someone watches (G12).
  `agents.start` and `agents.cancel` are T2: the picker puts them on a review card and nothing starts or
  stops until the person accepts it. Undo: change `tier` in `src/lib/actions/agents/index.ts`.
- **One start path.** `agents.start` calls `agentRunControls.start`, which calls `startLiveSession`,
  `startReturnRun` or `startAgentRun`; no check is copied. The card's recheck at the click reads the
  Before I fill list again, and the start path's own refusal ("route switched off", "login in use",
  the kill switch) comes back word for word as the row's error.
- **Which way a task starts** (`startKindOf`): a browser task with a recipe is a live session (MCA forms),
  an API task with a form is a GST return, and every other task (no recipe yet) starts the chat's agent
  run with that task as its specialist (`agentId` = the task id; `startAgentRun` still falls back to
  `pickSpecialist`). Undo: return `ask` only for the kinds wanted.
- **Before I fill is not stored separately.** It is the start card itself: the card's checks list each
  required item that is missing (they hold the card), the answer carries the list as a `checklist`
  block, and the card is an Ask review card, which the approval inbox already lists. So no new table
  and no new inbox source. A missing item only typed on the portal goes in `typeOnPortal` (G16); with
  no choice screen in chat, every other missing required item holds the card until it is in Suite.
  The browser's "Save and come back" lists stay where lane C put them. Undo: add a table and a source.
- **G14 in chat.** A live session needs the portal login named in the request ("with login kestrel-mca",
  `loginLabelFromText`); without it the card is held with that sentence. It is a label, never a password.
- **The period** is read from the person's words in code (`periodFromText`: "October", "Oct 2025",
  "FY 2025-26"); otherwise the card's default (last month, or last financial year). "may" counts as a
  month only with a year.
- **The model copies only the company and the agent's name** (the picker's `title`); code resolves the
  task with `pickSpecialist` and the run with `matchRuns` among the person's own open runs. Two runs
  that match get a question back with both drawn; none gets "I cannot find an open agent run".
- **Kept out of the agent loop** (`NOT_FOR_AGENT` gains `agents.`): a run never starts or stops another
  run, so specialists do not talk to each other. Undo: drop the prefix.
- **The two read tools sit at the end of `CONNECTOR_TOOLS`** (`connectors/agents.ts`), so the Phase 3
  order is unchanged and both the answer path and the agent loop offer them. `template_local` "what needs
  my approval" now reads the inbox (`listApprovalsInbox`) instead of `listPendingApprovals`, and "what is
  running" reads `listAgentRuns`; the model-written `approvals` template prefers the inbox when this turn
  read it. Undo: point the question back at `listPendingApprovals`.
- **The controls and the profile read load on first use** in the agents area, because they reach Auth.js
  through the route helpers and the registry must load in tests without it.
- **`assistRunPath`** now uses `roleAppSegment`, so a lead goes to `/app/lead/assist-runs` (it built
  `/app/intern/...`, a page that does not exist). Clients and developers still get no link.

## D2: the agent run block from a real run

- **The block carries `runId` and `controls` only when code drew it from a run's own view**
  (`agentRunBlockFromView`); a block the model wrote has neither, so it shows no buttons. The model's
  `agentRun` template uses the run this turn's `listAgentRuns` read when it names one (by id, by agent and
  company, or the only run read); otherwise it draws the model's slots as before. Undo: drop
  `realRunBlock` in `written.ts`.
- **Buttons call the actions, not the controls directly** (`POST /api/agent-runs/[id]/control` runs
  `agents.pause|resume|cancel` with `via: 'route'`, staff guard, kill-switch tiers honoured). Stop is a
  two-press confirm inside the block ("Stop this run? It cannot be carried on afterwards.") and the route
  refuses a cancel without `confirm: true`. The block is the person's own explicit press, like the Stop
  button on the live session page, so it does not make a second review card; a typed "stop the run"
  still goes through the card. Undo: make the button post a chat message instead.
- **Steps stay empty** on a drawn run: the four tables hold no common step list, so the block shows the
  status, the progress bar (when the run counts fields) and what it waits for. Undo: add a per-kind step
  list to `AgentRunView`.
- **The Tag bug does not reach the block.** `AgentRunBlock` draws the agent's name as a heading and the
  status with `Chip`, never `Tag`, so "GSTR-3B Agent" shows in full (render test). `Tag` itself is left
  as it is: it turns a regulator word into an area pill on purpose (R-43), and a change there would move
  every area pill in the app. Any new card that shows an agent name must not pass it to `Tag` as a string.
- **One copy of the live Stop.** The route did not swap to `agentRunControls.cancel`: that would answer
  409 for a session that has already ended (the route answers 200) and load every start path into the
  route. Instead both call `stopLiveSession` (`src/lib/live-browser/stop.ts`), which keeps lane B's order
  (cancel audit as the person first, broker stop, end). This replaces the A3 note that controls.ts
  repeats the route's steps. Undo: inline it again.

## D4: mock mode end to end

- **Vitest, not Playwright.** The chat start goes through the action picker's small model, a live service,
  and the broker and mock portal need Docker and Chromium; so the end to end runs in vitest with fakes only
  at the edges (repositories, `startReturnRun`/`runReturnAction`, `startLiveSession`, the viewer socket, the
  broker, the model reply). "Accept" runs `applyRow`, the step `decideChangeset` runs per accepted row.
  Undo: add a Playwright spec once a local broker and a model key are allowed.
- **"What needs my approval" now says "Nothing is waiting for your approval."** when the inbox is empty
  (it said "No approvals are pending."); the eval golden case and the pipeline test follow.

