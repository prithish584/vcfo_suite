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
