# Decisions

Every major choice the spec did not make. The owner reads this at each milestone.

| # | Date | Choice | Reason | How to undo |
|---|---|---|---|---|
| 1 | 2026-12-01 | Web search via Tavily (Brave fallback), query masked | Owner choice; Bedrock India has no Anthropic web search | Remove webSearch tool |
| 2 | 2026-12-01 | Zoho MCP hub added on top of own Zoho code | Owner choice | Remove MCP client source |
| 3 | 2026-12-01 | Any staff connects firm connectors, audited | Owner rule "all roles can do anything except client" | Restore requireAdmin on connector routes |
| 4 | 2026-12-01 | M0 taste and UI options: recommended options taken (PlanCard like Claude Code plan mode, Connections like Linear integrations) | Owner said "loop engineer it, notify once done" | Change TASTE.md Proposed and the two components |
| 5 | 2026-12-01 | Milestone reviews done by a fresh evaluator agent; owner reviews once at the end | Owner asked to be notified only when done | Set reviewed:false and stop per milestone |
| 6 | 2026-12-01 | Loop commits on branch loop/ask-general only; no push, no deploy | Loop-engineer rule; CLAUDE.md no commits to main without owner | git branch -D loop/ask-general |

## Proposals (planning turn, 2026-12-01; not yet taken)

| # | Proposal | Replaces | Reason |
|---|---|---|---|
| P1 | `mathjs` `evaluate` with a limited scope (no `import`, no `createUnit`) for the calculate tool | A hand-written arithmetic parser | Tested parser with no `eval`; GST, TDS and date helpers stay ours |
| P2 | Tavily over plain `fetch` (no SDK), Brave Search API as fallback | A Tavily SDK dependency | Two small REST calls; avoids a new package in the shared node_modules |
| P3 | `@modelcontextprotocol/sdk` Streamable HTTP client for Zoho MCP | Custom MCP client | Spec names it; needs the owner's word on installing into the shared node_modules (fix_plan C8) |
| P4 | Report list from `dhananjay1405/tally-mcp-server` (MIT) as the spec for new Tally reports | Inventing report shapes | Only if the owner picks C4 (a); avoid the AGPL Claudally fork |
| P5 | Reuse `src/lib/sharepoint/match.ts` `matchClientFolder` for findClient instead of adding a fuzzy-match library | `fuse.js` | Already tuned for client names |
| 7 | 2026-12-01 | Owner answered owner_must_choose ("go recommended"): C1 keep ASK_AGENT_LOOP_ENABLED default false in code, set it on App Runner at go-live | No surprise switch-on at the next deploy | Change the default in config.ts |
| 8 | 2026-12-01 | C2 (a): repositories accept a chat flag on AuthContext that widens intern reads, with a test per repository | Golden rule 2: access lives in repositories | Remove the flag |
| 9 | 2026-12-01 | C3 (a): batch card uses the existing "Accept all clear rows" and lists flagged rows under it | Reuse | Add a true Accept all |
| 10 | 2026-12-01 | C4 (c): Tally answers from synced vouchers (getTallyLedgers, listTallyVouchers); new connector reports deferred out of this spec | A new connector needs installs at each client | Build the reports and ship a connector release |
| 11 | 2026-12-01 | C5 (a): the gate runs refusal and misroute metrics with a scripted model; the owner judges usefulness live at M5 | No live keys in the loop | Add Bedrock credentials and live evals |
| 12 | 2026-12-01 | C6 (b): a firm-settings form stores WhatsApp, Email and Web search keys encrypted in the integrations repository, so they get a real Connect button; env vars stay as fallback | Owner wants a Connect button for every connector | Drop the form; show status only |
| 13 | 2026-12-01 | C7 (a): Outlook moves to Connections as a "Your mailbox" row, apart from firm rows | One place for connections | Move it back to Account |
| 14 | 2026-12-01 | C8 (b): before the first item that adds an npm dependency, replace the node_modules symlink in this worktree with its own install (`rm node_modules && npm ci`), then `npm install @modelcontextprotocol/sdk`; never install into the main checkout | Keep main untouched | Remove the dependency |
| 15 | 2026-12-01 | C9 (a): keep DECISIONS #5. C10 (a): keep this worktree | Owner choice | n/a |
| 16 | 2026-12-01 | Inline agent offers only read and memory tools; any write stays on the ask-run job until the hand-over (1.5) | A card made inline would wait on a job that never started, so nothing could resume the run | Pass all tools to driveAgent in inline.ts |
| 17 | 2026-12-01 | Replaces #16. Until show_plan (M2) exists, the inline agent offers every tool and treats the model's first action call as the "plan with writes": it hands over before the write runs, and the job runs that call first. The 1.4 test now asserts the action tool never runs inline instead of not being offered | A write cannot be planned if the tool is hidden; the spec's show_plan trigger arrives in M2 | Set handOver.beforeWrite false and filter action tools in driveAgent |
| 18 | 2026-12-01 | Agent first sits after the router guard: every staff intent except unsafe (greeting, capabilities, fact and explain included) goes to the inline agent. The pre-guard fast paths (local capability line, list templates, metrics, saved answers, labelled paste) still answer first because they never refuse and cost no model call | The guard is needed to keep refusing unsafe messages; the code-only paths are cheaper and already correct | Move the agent call above the pre-guard paths |
| 19 | 2026-12-01 | 1.7: the wide fill rule in fill/intent.ts is kept for one-client phrasings, because two locked intent tests ("bring bonterra data and fill it in unfilled fields in incorporation here", "take the bonterra documents and get the incorporation steps filled") depend on it and the agent has no fill tool until M2. Instead any request about many clients ("all clients", "every project") is never a fill shortcut, and the dead ends ("Which client?", "I cannot find X", "no open card") hand over to the agent when the loop is on. The isOpenMultiStep gate in route.ts is left as it is: since 1.6 every staff message reaches the inline agent before it, so it only runs when the loop is off or the inline agent could not start | Tests are locked; the spec's goal (no dead end for staff) is met without losing the single-client fill | Remove FILL_WORD/FILL_TARGET and change the two tests once the fill tool exists |
| 20 | 2026-12-01 | 1.8 rewrites only the prompt. The code guard ONE_AT_A_TIME in loop.ts and the single-client lockAskRun stay until M2 removes them, so for now the model may be told one card at a time by a tool result even though the prompt asks it to batch | The item and its test cover the prompt; removing the guard is a separate M2 item | Remove the guard now |
| 21 | 2026-12-01 | 1.9: the new SharePoint list tool sits in CONNECTOR_TOOLS (as SPEC Changes 6 places it), so the exact registry count in connectors/index.test.ts moves from 22 to 23 and the test now also names the new tool. The count stays exact; the last two are still the Phase 4 reads | The spec puts the tool in connectors/; an exact count must track the registry | Move the tool to agent/tools.ts only |
