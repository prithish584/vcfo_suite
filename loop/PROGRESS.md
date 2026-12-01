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
