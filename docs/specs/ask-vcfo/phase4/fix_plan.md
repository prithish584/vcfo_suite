# Phase 4 fix plan: one chat commands every agent

The spec is frozen: `docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md`, section "Phase 4. One chat commands
every agent". This file is the to-do list. Each item is one turn: test first, build, run the gate, tick
the box, and add one line to `PROGRESS.md`. Every major choice goes in `DECISIONS.md` with the reason
and how to undo it. Two red gates in a row on one item: stop and report.

Gate for every item: `npm run typecheck`, the item's tests with `npx vitest run <paths>`, and
`npm run lint` with 0 errors. Full `npm run check` at each milestone.

Lanes run in parallel and own different files. A lane never edits another lane's files.

## Owner must choose

- None yet. Write here anything the spec leaves open and pick the safe default meanwhile.

## Milestone 1: one run contract and controls (lane A)

- [x] A1 `src/lib/agent-runs/contract.ts`: one status set (queued, running, waiting_person, paused, done,
      failed, cancelled), the `AgentRunView` type, and a map from each table's own status. Test: every
      status of `live_browser_sessions`, `assist_agent_runs`, `gst_return_runs` and `ask_runs` maps to one
      contract status.
- [x] A2 Adapters over the four tables through their repositories, and `agent-runs-overview.ts` extended
      to all four. Test: repository scope (owner, firm admin, other firm denied).
- [x] A3 Controls `start`, `status`, `pause`, `resume`, `cancel` for every route kind, refusing what a
      kind cannot do with a clear reason. Live-browser pause uses the existing WebSocket message. Test:
      each kind and each control.

## Milestone 2: audit and one approval inbox (lanes B and C)

- [x] B1 Live-browser sessions write `audit_events` (start, pause, resume, cancel, submit-ready, end).
      Test: each event written once.
- [x] C1 `src/lib/approvals/` and a repository that lists everything waiting for this person: changeset
      cards, Before I fill lists, OTP requests, certifier attestations. Test: role scope.
- [x] C2 The inbox on the control room page, and the `approvals` block hydrated from it in chat. Test:
      render test and a block hydration test.

## Milestone 3: chat commands (lane D, after A and the Phase 3 wiring)

- [x] D1 `src/lib/actions/agents/`: `agents.list`, `agents.start`, `agents.status`, `agents.cancel`
      (plus pause and resume) through `defineAction`. `agents.start` runs the same checks as
      `startLiveSession` and shows the Before I fill list as a card. Test: registry and role tests.
- [x] D2 The `agentRun` block hydrated from a real run. Test: hydration test.
- [x] D3 Specialist playbooks: memory rows with `agent_id` set, read for the agent's runs, proposed from
      the agent's runs. Test: an agent rule reaches only that agent's prompt.
- [x] D4 Mock-mode end to end: start a run from chat, see it in the control room, pause, resume, cancel.

## Safety that holds throughout

Guards G1 to G18 stay. The chat starts and watches a run; a person still types login, captcha and OTP
and still presses Submit. Runs stay attended (G12). No live portal, no RDS, no deploy, no commit.
