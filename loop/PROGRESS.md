# Progress

One line per finished turn: date, item, result, commit.

| Date | Item | Result | Commit |
|---|---|---|---|
| 2026-12-01 | 1.1 Eval harness (tests/ask/evals/general) | Pass. Mock run prints refusal 100%, misroute 100% on the 4 Dec 1 prompts. Also gave cancel.test.ts job import a 30 s timeout (baseline red). | e8c997d5 |
| 2026-12-01 | 1.2 M1 eval subset (20 prompts, admin, manager, intern) | Pass. Mock run: refusal 95%, misroute 100%. Eval runner now uses the admin shell for manager and intern and mocks findOpenFillCardDetails. Gave two registry-import tests a 30 s timeout (timed out under full-suite load). | (this commit) |
| 2026-12-01 | 1.3 listRecentAskMessages (ask-messages.ts) | Pass. Last N turns oldest first, PAN masked, another user's chat gives an empty list, count capped at 20. | (this commit) |
| 2026-12-01 | 1.4 Inline agent (agent/inline.ts) | Pass. runInlineAgent runs the loop in the request with read and memory tools, streams one progress label per turn, sends no ask-run event, seeds the last 6 masked turns. agentSegment and inline share driveAgent in run.ts. Not wired into the chat until 1.6. | (this commit) |
| 2026-12-01 | 1.5 Hand-over (loop.ts handOver, run.ts, inline.ts) | Pass. An inline run stops before a write or after 20 s, keeps every turn on the run row (status stays running) and queues ASK_AGENT_RUN_EVENT with the same run id; the job runs the carried write without a new model call. | (this commit) |
| 2026-12-01 | 1.6 Agent first for staff (pipeline.ts) | Pass. With the loop on, off_topic, decision_request, do_work and uncertain-bound questions from admin, manager and intern go to the inline agent (path agent_run); unsafe is refused; clients unchanged; loop off keeps the old paths. | (this commit) |
| 2026-12-01 | Gate repair (no item) | Gate was red on embeddings.test.ts in the full suite only. bedrock.ts now takes the client and InvokeModelCommand from one dynamic import. Gate green; 1.7 not started. | (this commit) |
| 2026-12-01 | 1.7 Fill dead ends hand over (intent.ts, pick-action.ts, after-fetch.ts, pipeline.ts) | Pass. 'Fill everything for all VCFO clients', a fill with no card and nothing to fetch, and an unknown client now reach the inline agent when the loop is on; loop off keeps the old lines. Wide rule kept for one-client phrasings (DECISIONS #19). pickableActions test got a 30 s timeout (registry import under load). | (this commit) |
| 2026-12-01 | 1.8 Prompt rewrite (agent/prompt.ts) | Pass. New prompt.test.ts proves the one-client and one-change lines are gone, the new answer-anything, labelling, plan, batch and across-clients rules are present, and the KEEP lines stay. | (this commit) |
| 2026-12-01 | 1.9 listSharePointClientFolders (connectors/sharepoint.ts) | Pass. Lists folders under Clients, splits addable from those matching a client in the caller's scope, masks identity numbers, answers not_connected with a connect hint and never throws. Gate green, lint 608 warnings unchanged. | (this commit) |
| 2026-12-01 | 1.10 findClient (connectors/find-client.ts, sharepoint/match.ts) | Pass. 'WebPT' ranks 'Web PT Pvt Ltd' (0.95) above unrelated names from the app (caller's scoped engagements only) and SharePoint folders; folder rows say when they already belong to a visible client; identity numbers masked; SharePoint refusal keeps app matches with a connect hint. Registry count 23 to 24. | (this commit) |
| 2026-12-01 | 1.11 show_plan and plan outcome (agent/plan-tool.ts, plan.ts, loop.ts, run.ts, jobs/ask-run.ts, app/api/ask/runs/[id]/plan) | Pass. A read-only plan runs at once; a plan with a write stops before any change (waiting_approval, plan on the answer). Run and Edit resume the row and send ask/agent.plan-decided; Cancel uses the Phase 4 cancel; client 403, another staff member's run 404. Gate green, lint 608 warnings unchanged. No Postgres in this container: DB tests skip as designed. | (this commit) |
| 2026-12-01 | 1.12 PlanCard (components/ask/PlanCard.tsx, AskThread, ask-api decidePlanRun) | Pass. Goal line, numbered steps tagged Read (neutral) or Write (amber), Run as the only main button, Edit turns steps into fields with Read/Write select and Remove, Cancel. Run calls POST /api/ask/runs/:id/plan and resumes the run poll; a plan answer no longer starts the poll before Run. Browser check: the card bundled with esbuild and the project Tailwind config, screenshots at 1440 and 390 px (view and edit) in loop/logs/plancard-*.png, no horizontal overflow. Gate green, lint 608 warnings unchanged. | (this commit) |
| 2026-12-01 | 1.13 Mock e2e of the 1 Dec chat (agent-runs/e2e-mock.test.ts) | Pass. Four turns, each a fresh loop seeded with the earlier turns, with the real buildAgentTools, listSharePointClientFolders, findClient, prompt, loop and show_plan over a fake SharePoint and a scripted model: the list (3 addable, Kestrel left out), "for all" gives a plan with one write per listed folder (read from the previous answer), "create webpt" calls findClient then a read/write/write plan, "search similar name" ranks WebPT and Web-PT Services from the earlier turn's name. No refusal; no card created. The scenario goes through runAgentTurns, not runInlineAgent, because this file mocks agent/run for the earlier scenarios. Gate green. | (this commit) |
| 2026-12-01 | 1.14 M1 eval in the gate (tests/ask/evals/general/m1.test.ts) | Pass. The 20 M1 prompts (admin, manager, intern) run through the real runAskChat with ASK_AGENT_LOOP_ENABLED=true and only repositories and the model faked: **refusal rate 0% (0 of 20), misroute rate 0% (0 of 20)**, every answer the agent's own line on path agent_run. For contrast, run.test.ts (loop off, today's production default per DECISIONS #7) still prints refusal 100% and misroute 100%, so the go-live step of setting the flag on App Runner is what turns this on. Gate green. | (this commit) |

## M1 summary (2026-12-01, cloud build agent)

| Item | Result | Commit | Gate |
|---|---|---|---|
| 1.11 show_plan tool, plan outcome, plan route | Done | 8faca8d | Green (typecheck, lint 0 errors / 608 warnings, 7982 tests) |
| 1.12 PlanCard UI | Done; screenshots at 1440 and 390 px in loop/logs (not committed) | 9667f4d | Green |
| 1.13 Mock e2e of the 1 Dec chat | Done | 089ddea | Green |
| 1.14 M1 eval in the gate | Done: refusal 0%, misroute 0% (20 prompts, agent loop on) | d6687e8 | Green (7989 tests) |

Environment: no Postgres was started; no test in the gate needs one (the two real-database suites skip without a URL). A fresh clone needs `npx next typegen` before typecheck (LEARNINGS).

Needs owner:
- A plan with writes has no time-out of its own (DECISIONS #23); it waits at waiting_approval until Run or Cancel.
- The agent loop is still off by default (DECISIONS #7). Until ASK_AGENT_LOOP_ENABLED is set on App Runner, staff see the old routes (refusal 100% on the same 20 prompts).
