# Ask VCFO as a general assistant for every staff role, plus Connections in Settings (v3)

## Context
The owner talks to the whole tool through Ask VCFO: questions about any data, connector look-ups, calculations, "what do we need from each client", planning, and doing the work. Today it refuses or misroutes most of these. The live failures on 1 Dec 2026 are below.

The owner decided on 1 Dec 2026:
1. Drop every rule that stops the chatbot from answering.
2. All staff roles may do anything in chat. Clients stay on the portal answers only.
3. Every connector gets a **Connect** button in Settings.

Success is measured on any prompt, not on a few fixed ones: an eval set of real prompts across roles, scored for refusals, misroutes and correctness.

## Review of v2: what was wrong and the fix (Desktop skills applied)
| # | Problem in v2 | Skill or check | Fix in v3 |
|---|---|---|---|
| 1 | Success was proven by routing tests on 6 prompts, the same "works only for my prompts" trap | loop-engineer: "tests pass but product wrong" | **Eval set of 60 varied prompts** in `tests/ask/evals/`, with refusal rate as the main metric (target 0 for staff) and a model judge for usefulness |
| 2 | Every message became a background job with 2 s polling, so simple questions get slow | failure mode 6: simple became complex | **Two speeds, one brain:** read-only work runs inline and streams. Only a plan with writes, or work over 20 s, moves to the background job. |
| 3 | `webSearch` still said "Anthropic server tool", against the decision | DECISIONS discipline | Tavily or Brave through our own tool, query masked first |
| 4 | Zoho connect and disconnect routes are `requireAdmin`, against "any staff" | spec vs code | Change to `requireStaff`. The audit log records who did it. |
| 5 | Zoho MCP keys need encrypted storage, and `CREDENTIALS_ENCRYPTION_KEY` is **not set in production** | production wiring is its own milestone | Store them in the `integrations` repository, encrypted. Setting the key on App Runner is an owner step before go-live. |
| 6 | No thin end-to-end slice first: M1 was routing only | loop-engineer: one slice first | **M1 = the owner's real failing chat, end to end** |
| 7 | No frozen spec, fix_plan, DECISIONS, LEARNINGS, evaluator or breakers | loop-engineer, before the loop | Added in "Build method" |
| 8 | UI built with no references or options | research-first steps 2 and 4, taste-keeper | 3 references and 2–3 ASCII options for PlanCard and Connections. The owner picks before UI work. |
| 9 | No TASTE.md | taste-keeper | Write `TASTE.md` from memory, mirror it in 3 lines, the owner says yes |
| 10 | Generic `queryRecords` and `records.update` could sprawl | failure modes 2 and 6 | Allow-listed entities and fields only, through existing repositories, and each entity gets a test |
| 11 | More tools from web, MCP and SharePoint means more prompt-injection risk | safety KEEP list | Tool results are wrapped as data. MCP and web results never trigger a write without a card. A test plants an "ignore rules" document. |
| 12 | Raised budgets had no stated cost | owner visibility | About 10M tokens a day on Sonnet via Bedrock is roughly US$30–40 a day at most. Usage is shown in Settings → Ask usage. |

## Research: prior work (research-first)
| Need | Found | Verdict |
|---|---|---|
| Zoho | Official **Zoho MCP** hub and the Books MCP ([docs](https://www.zoho.com/in/books/help/mcp/zoho-books-mcp.html)) | **adopt** as a tool source; our own Zoho code stays for receivables |
| Microsoft 365 | No first-party Microsoft MCP found. Softeria [ms-365-mcp-server](https://github.com/softeria/ms-365-mcp-server) | **build** on our Graph tokens, borrowing its tool list |
| Tally | [dhananjay1405/tally-mcp-server](https://github.com/dhananjay1405/tally-mcp-server) (MIT per mcp.so; the Claudally fork is AGPL, avoid) | **extend** our `tools/tally-connector` with its reports |
| MCP into the model | Anthropic MCP connector ([docs](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector)) is not on Bedrock | **build**: the app is an MCP client (`@modelcontextprotocol/sdk`) |
| Web search | Anthropic web search is not on Bedrock | **adopt** Tavily, with Brave as fallback |
| Plan then approve (UI) | Claude Code plan mode, Cursor agent plan, ChatGPT agent "confirm before acting" | References for PlanCard |
| Connections page (UI) | Linear Settings → Integrations, Vercel Integrations, Notion Connections | References for the Connections layout |

## Owner decisions (1 Dec 2026), to go in `DECISIONS.md`
- Web search goes through a search API (Tavily, then Brave), with the query masked. Key `WEB_SEARCH_API_KEY`.
- The Zoho MCP hub is added on top of our Zoho code.
- Any staff role may connect or disconnect firm-wide connectors, and it is audited.
- Production stays on Bedrock India (`infra/variables.tf:130`). The agent model uses the `smart` India profile, which `config.ts` already maps.

## Design
```
 staff message
   │  teach/memory command? ─► fast path (unchanged)
   │  exact shortcut? ("fill it" + open card, exact GST command) ─► fast path
   ▼
 AGENT (one brain)
   inline, streaming ── reads, calculations, web, connector look-ups ──► answer   (most questions)
        │ needs writes or > 20 s
        ▼
   PLAN CARD  ☐ find WebPT in SharePoint ☐ create client+project ☐ fetch files  [Run] [Edit] [Cancel]
        │ Run
        ▼
   background job (ask-run) ─► BATCH CARD [Accept all] [Review each] ─► done line + links
 connector off ─► "Zoho is not connected" + [Connect] button (deep link to Settings → Connections)
 no tool fits ─► best answer it can give + "missing tool" logged for Teach
```

### What is dropped, raised, built and kept
```
 DROP   off-topic · "no decisions" · "can't do from chat" · "not certain" refusals (staff)
        wide fill / GST / paste traps · "Which client?" · "cannot find" · isOpenMultiStep gate
        one card at a time · one client per run · no memory of last turn · SharePoint fetch and agents.* hidden
        intern own-projects-only (chat reads) · admin-only client create and connector connect
 RAISE  turns 40 · run tokens 600k · rate 120/h, 1000/day · daily 10M
 BUILD  inline agent + plan card + batch card · SharePoint list · findClient · queryRecords · calculate
        webSearch · create client+project · fill tool · records.update · email/WhatsApp cards
        MCP client (Zoho MCP) · Tally reports · Connections page
 KEEP   T4 never runs · every write via a card · identity masking · document text is data
        no OTP/submit on live portals · kill switches · clients portal-only
```

## Changes by area
1. **Routing** (`src/lib/ask/pipeline.ts`, `fill/intent.ts`, `do/pick-action.ts:236`, `fill/after-fetch.ts:62`): staff messages go to the agent after teach and memory commands. Remove the wide fill rule. Refusal intents (`off_topic`, `decision_request`, `do_work`, uncertain) go to the agent; `unsafe` stays. Dead ends hand over to the agent.
2. **Inline agent** (`src/lib/ask/agent/loop.ts`, `run.ts`): run `runAgentTurns` inside the chat request with status events streamed through the existing `emit`. Hand over to the `ask-run` job on `show_plan` with writes, or after 20 s. Seed the loop with the last 6 masked turns (new `listRecentAskMessages`).
3. **Prompt** (`agent/prompt.ts`): answer anything. Label general knowledge and recommendations. Plan before writes, batch them, and work across clients.
4. **Plan and batch:**
   - `show_plan` tool, `plan` outcome, the event `ask/agent.plan-decided`, and the route `app/api/ask/runs/[id]/plan/route.ts`. Status reuses `waiting_approval`; no migration.
   - Remove `ONE_AT_A_TIME` and the single-client `lockAskRun`.
   - One changeset with many rows, with `engagementId: null`. Accept all already exists.
5. **Roles:**
   - `chatScope(ctx)` in `src/lib/auth.ts` gives staff firm-wide reads in agent tools.
   - All actions use `STAFF_ROLES`.
   - `createProjectWithClient` accepts staff when called from an accepted card.
   - Zoho connect and disconnect routes use `requireStaff`.
6. **Tools** (`src/lib/ask/tools/connectors/`, `src/lib/actions/{clients,fill,records,messaging}/`):

   | Tool | Kind | Reuses |
   |---|---|---|
   | listSharePointClientFolders | read | `openClientsRoot`, `listClientFolders`, `graphListChildren`, `matchClientFolder` |
   | findClient | read | `matchClientFolder` over app clients and SharePoint folders |
   | queryRecords | read | allow-listed list repositories |
   | calculate | read | a small parser, plus GST, TDS and date helpers, with no `eval` |
   | webSearch | read | Tavily or Brave, query masked |
   | mcp_* (Zoho MCP) | read / write via card | `@modelcontextprotocol/sdk` client |
   | tally reports | read | the extended tally-connector |
   | createProjectWithClient | T2 | the repository; the email can be edited on the card; the welcome email is off by default |
   | fill.start | T2 | `startFetchThenFill`, `startFill` |
   | records.update | T2 | allow-listed fields through existing update repositories |
   | email.send, whatsapp.send | T3 | `send-email.ts`, `send-whatsapp.ts` |
   | sharepoint.fetch, agents.* | T1 / T2 | un-excluded |
7. **Connections** (`src/views/settings/connections/`, `GET /api/connections`):
   - One card per connector: Microsoft 365, Zoho (OAuth), Zoho MCP, GSTZen, Tally (pairing), WhatsApp, Email, Web search.
   - Each card shows status, Connect/Reconnect, Disconnect, last used and last error, and reuses the existing routes.
   - The Outlook card moves here from Account.
   - The chat shows a [Connect] button whenever a connector is off.
8. **Config** (`src/lib/ask/config.ts`): the raised defaults, and `ASK_AGENT_LOOP_ENABLED` defaults to true.

## Build method (loop-engineer)
- **Spec:** freeze this plan as `docs/specs/ask-general/SPEC.md`. Add `loop/fix_plan.json` (items with `done_means`, `test` and `passes`), `loop/DECISIONS.md`, `loop/LEARNINGS.md` and `loop/PROGRESS.md`.
- **Worktree:** `.claude/worktrees/agent-a3d097a8fb04e48f1` with node_modules symlinked. One loop per worktree.
- **Gate:** `npm run check` plus the eval subset for the milestone. Tests are locked, and there are no stubs.
- **Breakers:** stop after 2 red turns, 3 turns with no progress, any secret, deploy or RDS step, or a `loop/STOP` file.
- **Milestone review:** a fresh skeptical evaluator agent runs the app in the browser (design-rules screenshots at desktop and phone), then the owner reviews.

| M | Slice | Done means |
|---|---|---|
| M0 | TASTE.md mirror; ASCII options for PlanCard and Connections (3 references each) | Owner says yes and picks the options |
| M1 | **Thin slice:** agent first for staff, inline agent, last-turn memory, listSharePointClientFolders, findClient, the plan card (read-only auto-run), the fill-rule fix | The owner's exact 1 Dec chat replays in a mock e2e: list SharePoint clients that can be added, "for all", "create webpt…" with a plan, "search similar name". Eval refusal rate 0 on a 20-prompt subset. |
| M2 | Batch card, many clients, createProjectWithClient, fill tool, sharepoint.fetch | Mock e2e: "create all VCFO clients from SharePoint" gives plan, then one batch card, then Accept all, then the clients exist |
| M3 | queryRecords, calculate, records.update, email and WhatsApp cards, roles widened | Full 60-prompt eval (every role) has refusal rate 0 and judge usefulness ≥ 80% |
| M4 | Connections page and `/api/connections`; Zoho staff guard; webSearch; MCP client with Zoho MCP; Tally reports | Each card shows real status locally. Zoho MCP tools appear when connected. The injection test passes. |
| M5 | Live local run with real Bedrock, SharePoint and Zoho, as admin, manager and intern | Owner review. Then the owner's go-live steps: set `ASK_AGENT_LOOP_ENABLED`, `CREDENTIALS_ENCRYPTION_KEY`, the Zoho keys and `WEB_SEARCH_API_KEY` on App Runner. |

No commit without the owner's word. No deploy or RDS change.

## Verification
- `npm run check`: 0 type errors, 0 lint errors, all tests green, and the lint warning count stays at or below the baseline.
- Evals (`tests/ask/evals/`): 60 prompts across admin, manager, intern and developer. The set covers data questions, connector questions, calculations, "what data do we need from each client", planning, decide-for-me, off-topic, follow-ups and the 1 Dec live failures. Metrics: refusal rate (0), misroute rate (0) and judge usefulness (≥ 80%). A client set checks that clients still get portal answers.
- Mock e2e (`src/lib/agent-runs/e2e-mock.test.ts`): the M1 and M2 scenarios.
- Security tests: a planted-instruction document and web result; an intern read in chat; writes still require a card; T4 is still refused.
- UI: design-rules screenshots of PlanCard, the batch card and Connections at 1440 px and 390 px.
- Live: `npm run dev` with real connectors, replaying the 1 Dec chat and 10 random asks per role.
