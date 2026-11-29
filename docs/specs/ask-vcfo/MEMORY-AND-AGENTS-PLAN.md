> Approved by the owner on 29 Nov 2026. Phase 1 and Phase 1B are being built on the branch `feat/ask-memory`; what was built differently is listed in `MEMORY-DECISIONS.md`.

# Ask VCFO: memory, a learning loop, and one chat that commands every agent

## Context

The owner teaches Ask VCFO the same things again and again. Each mistake becomes a code
change, and the next prompt brings a new mistake. The owner asked whether a tool such as
Supermemory solves this, how others solved it, and what to build so that one chat can
command an agent for every registration, compliance and MCA portal task.

What the code shows today (three read-only explorations, 29 Nov 2026):

| Finding | Where |
|---|---|
| The model sees only the last 2 turns of a chat. There is no summary. | `src/lib/ask/generate.ts:201` |
| `ask_memories` exists (migration 0047) but no code reads or writes it. | `src/db/schema-ask.ts:281` |
| Thumbs up and down are saved and never read. | `src/db/repositories/ask-feedback.ts:16` |
| When a person edits a proposed value, the model's wrong value is overwritten and lost. | `src/lib/ask/changeset/apply.ts:166-174` |
| Every correction so far is hardcoded text in a prompt or an `if` in code. | `generate.ts:74-120`, `data-router/read.ts:136`, `pipeline.ts:329` |
| Answers run on Haiku with at most 5 tool rounds. The planned agent loop (`models.agent`, `runMaxTurns`) is defined and unused. | `config.ts:71,157` |
| Ask cannot call Zoho, Tally, Outlook, GSTZen or any card agent. Only SharePoint fetch is reachable. | `src/lib/actions/*`, `src/lib/ask/tools/*` |
| Card agents have four run tables with four status sets and no shared start, pause or cancel. | `live_browser_sessions`, `assist_agent_runs`, `gst_return_runs`, `ask_runs` |

So the cause is not a missing memory product. The app has no path from "the owner
corrected it" to "it never happens again". A memory product alone would not fix that.

## What others did, and what we take from it

| Source | What they do | What we copy |
|---|---|---|
| Harvey (legal) | Memory scoped to user, client and matter. People can see, edit and switch off what it remembers. A registry shows every agent and its runs. | The scopes, the visible memory page, the agent registry. |
| Basis (accounting) | A supervising agent hands work to sub-agents. A shared layer records the assumption behind each decision. Evals check behaviour. | Supervisor plus specialists. Behaviour tests per agent. |
| Puzzle (month-end close) | Fixed stages, each with a human approval gate. | Gates between stages, which the changeset card already gives us. |
| Anthropic guidance | Add a rule only after a seen failure. Turn each failure into a regression test. Keep procedures in skill files, facts in memory. | The correction-to-rule-to-test loop. |

Decision on memory products:

| Option | Verdict | Reason |
|---|---|---|
| Supermemory | No | Its self-host server is a closed binary and cannot use our Postgres. The cloud holds client data outside India. |
| Mem0 | No | It works with pgvector, but it only extracts facts. Our failures are wrong procedures, not forgotten facts. Pricing and licence were unstable in 2026. |
| Zep / Graphiti | No | Needs a graph database. The self-host edition is deprecated. |
| Letta | No | A second agent server to run. |
| Claude Managed Agents memory stores | No | Data sits with Anthropic and is not eligible for zero data retention. We run on Bedrock India for residency. |
| Our Postgres + pgvector + Inngest + Anthropic SDK | Yes | No new vendor. The table, the embeddings, the approval card and the eval runner already exist. |

## The plan

Five phases. Each one is useful alone and each needs its own "go". Branch `feat/ask-memory`
for phases 1 and 2. No deploy and no RDS migration without the owner.

### Phase 1. The learning loop (fixes the daily pain)

Goal: a correction is captured once, approved once, then applied on every later prompt and
guarded by a test.

1. **Memory repository.** Add `src/db/repositories/ask-memories.ts` (the file `BUILD-PLAN.md:47`
   names). It takes an `AuthContext`. Migration `0074_ask_memory_loop` extends `ask_memories`:
   - `kind` gains `rule` and `fact` beside `preference`, `playbook`, `synonym`.
   - Scope columns: `client_id`, `engagement_id`, `agent_id` (all nullable). Null on all means firm-wide.
   - `source_message_id`, `source_changeset_row_id`, `wrong_value`, `right_value`, `outcome`
     (`kept` or `reverted`), `version`, `embedding`.
2. **Capture points.** Each writes a row with status `proposed`.
   - Changeset row edit: keep the model's value before overwriting (`changeset/apply.ts:166`).
   - Thumbs down: add a short "what was wrong" box, and read `ask_answer_feedback`.
   - Chat: "remember that ..." or "always ..." becomes a `memory.save` action through
     `defineAction` in a new `src/lib/actions/memory/` area.
   - A personal preference applies at once for that person. A firm, client or agent rule waits for review.
3. **Review page.** Extend the existing admin gaps page (`/api/ask/admin/gaps`,
   `question-gaps.ts`) with a "Teach" queue: approve, edit, reject, set scope. Add a memory
   page where staff see, edit and switch off what Ask remembers.
4. **Recall.** In `buildSystem` (`generate.ts:158`):
   - Approved firm rules go in the cached fixed block next to `ASK_PLAYBOOK`.
   - Person, client and engagement memories go in the per-turn block, chosen by scope first
     and then by the existing rank fusion in `retrieve.ts`.
   - The data router (`data-router/read.ts`) and the action picker (`do/pick-action.ts`) load
     `synonym` and `rule` rows for their step, so document-type rules stop living in code.
   - A memory can never grant a permission. Roles and `AuthContext` stay in code.
5. **Regression case per rule.** Approving a rule also stores a test case (question, wrong
   answer, right answer) in a new `ask_eval_cases` table. `npm run eval:live` runs the 61
   golden cases plus these. Add an LLM judge for free-text cases. A failed case blocks a release.
6. **Longer chat memory.** Send a rolling summary plus the last 6 turns instead of 2. Store
   the summary on `ask_conversations`. Use server-side compaction where the provider supports
   it; check Bedrock India first (`provider/residency.ts`).
7. **Trace.** Store the prompt and memory ids used for each answer, so a bad answer can be
   traced to the rule that was missing or wrong.

### Phase 2. The real agent loop

Build layer 3 and 4 of `docs/specs/ask-vcfo/MASTER-PLAN.txt` as written there.

- `src/lib/ask/agent/` and `src/jobs/ask-run.ts`: one orchestrator on `models.agent`
  (Sonnet 5.5), capped by `runMaxTurns` and the token budget, running inside an Inngest function.
- Approval uses `step.waitForEvent` (not used anywhere yet) with a timeout that cancels the run.
- Tools are built from the action registry (`src/lib/actions/registry.ts`) and the read tool
  records, filtered by role in code, so `pipeline.ts:670-688` stops assembling them by hand.
- The agent gets two memory tools: `memory.search` and `memory.propose`. It cannot approve.
- The cheap paths in `pipeline.ts` stay first. The agent loop runs only for `do_work` and
  open questions.

### Phase 3. Connectors as tools

Each is a read tool over a scoped repository. No model writes SQL.

| Connector | New tools | Note |
|---|---|---|
| Zoho | invoices, contacts, payroll lists | `src/lib/integrations/zoho/` is read-only today; reuse it. |
| Tally | ledgers, vouchers from the last sync | Reads `tally_sync_jobs` results. |
| Outlook | search and read mail, read calendar | Needs `Mail.Read` and `Calendars.Read`; each person reconnects once. |
| SharePoint | search and read text | Wrap `src/lib/sharepoint/graph.ts` as a tool beside the `sharepoint.fetch` action. |
| GSTZen | return status, notices, GSTIN check | Reuse `src/lib/gstzen/`. |
| Receivables, board meetings | list and status tools | These areas have no actions yet. |

### Phase 4. One chat commands every agent

1. **One run contract.** Add `src/lib/agent-runs/` with one status set (`queued`, `running`,
   `waiting_person`, `paused`, `done`, `failed`, `cancelled`) and adapters over the four
   existing tables. Extend `agent-runs-overview.ts`, which already merges three of them.
2. **Uniform controls.** `start`, `status`, `pause`, `resume`, `cancel` for every route kind.
   Pause today exists only as a WebSocket message in `services/live-browser/src/session.ts:316`.
3. **Ask actions.** A new `src/lib/actions/agents/` area: `agents.list`, `agents.start`,
   `agents.status`, `agents.cancel`. `agents.start` runs the same checks as
   `startLiveSession` (`src/lib/live-browser/start.ts:75`) and the same "Before I fill" list
   (`src/lib/card-agents/before-fill.ts`), shown as a card in chat.
4. **One approval inbox.** Changeset cards, Before I fill, OTP requests and certifier
   attestations appear in one list, in chat and on the control room page.
5. **A specialist per task.** An agent stays a catalog entry (`src/lib/assist-agents/catalog.ts`)
   with its recipe and pack. Each gains its own playbook: memory rows with `agent_id` set.
   The orchestrator picks the specialist; specialists do not talk to each other.
6. **Audit.** Live-browser sessions write `audit_events`, which they do not today.
7. **Safety stays.** Guards G1 to G18 hold. The chat starts and watches a run; a person
   still types login, captcha and OTP and still presses Submit. Runs stay attended (G12).

### Phase 5. Portal automation (on hold)

MCA live filing and GST live registration wait for the CS opinion. Keep the recipe engine.
Do not adopt Skyvern (AGPL) or a vision agent on live portals. Stagehand (MIT, TypeScript)
may be tried later on the mock portals only, to repair a recipe when a portal page changes.
Decide which GST REG-01 code is the source: the in-repo extension or the sibling `vcfo_assist` repo.

## Added 29 Nov: answer templates and the loop-engineer skill

The owner asked for two more things: answers as good-looking as LCC's, from predefined
templates so the model does not spend tokens on layout; and a new skill built from the
loop engineering playbook on the Desktop.

### What LCC really does (and what Ask VCFO lacks)

LCC has no HTML templates. It has 7 fixed block types (text, decision, kpis, list, facts,
steps, numbered). The model sends a small flat JSON list, Rust checks it, and React draws it.
Ask VCFO already works the same way with 9 visual shapes (`src/data/ask/schema.ts:148`), so
the mechanism is right. The differences that make LCC look better and cost less:

| LCC does | Ask VCFO today | Take it? |
|---|---|---|
| An answer is a list of several blocks. | One `line` plus at most one `visual`. | Yes. |
| A list item is only a record id. The card is drawn from the record. | The model writes every title, date and status. | Yes. Biggest token saving, and the model cannot get a value wrong. |
| KPIs and facts are short `label|value|tone` strings. | `visual` is an untyped nested object described in prose. | Yes, with strict structured output. |
| Fixed replies for off-topic, decision and not-in-data, with no answer call. | Partly (refusals, capabilities). | Extend. |
| The tool list and the guard prompt are cached. | Only the system block is cached. | Yes. |
| History is 4 turns, each cut to a length. | 2 turns. | Covered by Phase 1 step 7. |
| A per-person Library re-runs a saved question for today's figures. | Saved answers are static. | Later. |
| A live eval of 18 questions with an expected badge each. | 61 golden cases. | Add the expected template to each case. |

### Phase 1B. Answer templates

Rule: the model never writes HTML or layout. It picks a template id and sends slots. Code
fills the rest from tool results. Templates are React components made only from design-system
parts and tokens, so the look is fixed and cannot drift.

1. **Template registry.** New `src/lib/ask/templates/`. `defineTemplate` holds: id, one-line
   description, shells and roles, a compact slot schema (zod), `hydrate(slots, toolResults)`
   which returns the typed block, and the tools it may draw from. It follows the shape of
   `defineAction` (`src/lib/actions/types.ts:45`) and `defineMetric` (`src/lib/ask/metrics/define.ts:94`).
   The existing 9 visuals move into it unchanged.
2. **Blocks.** `answerEnvelopeSchema` (`src/data/ask/schema.ts:313`) gains `blocks[]`, each a
   template id plus slots. `line` and `visual` stay, so stored answers still render.
   `VisualRenderer` (`src/components/ask/visuals/VisualRenderer.tsx:18`) becomes a block
   renderer that reads the registry.
3. **Record cards by id.** For list templates the model sends ids only. `hydrate` builds each
   card from the record a tool returned this turn. `validateAnswer` (`src/lib/ask/validate.ts:94`)
   refuses an id that no tool returned, as it already does for citations.
4. **New templates** (each one component in `src/components/ask/visuals/`):

   | Template | For | Built from |
   |---|---|---|
   | `kpis` | counts with a tone | `DashHero` stat tiles |
   | `records` | projects, tasks, filings, invoices by id | `Chip`, `OwnerChip`, `toneFor` |
   | `table` | any small grid, with a total row | the existing table primitive |
   | `decision` | a call the firm must make | `DashSection`, tone `warn` |
   | `checklist` | documents wanted, received, missing | `StepMark`, `FileBadge` |
   | `deadlines` | due dates by week | `Chip` tones |
   | `clientBrief` | one client: status, next step, open items | `DashSection` |
   | `ledger` | Zoho or Tally amounts, ageing buckets | `DashBarChart`, `table` |
   | `agentRun` | one run: stage, progress, what it waits for | `StepLink`, `PhaseBar` |
   | `approvals` | everything waiting for this person | `records` rows with buttons |
   | `draft` | an email or WhatsApp draft with Send and Edit | `buttonVariants` |
   | `sources` | documents read, with page links | `FileBadge` |

   Every number sits in a design-system card (R-60). No gradients, no dashed edges, no pills,
   Roboto only, colour only as information, as `docs/context/notes/design-system.md` requires.
5. **No-model path first.** A table maps intent plus tool to a template. When the router's
   intent and the tool result fit a template, code fills it and the answer costs no generation
   call. This widens what `local-match.ts` and the metric catalog already do. New `ASK_PATHS`
   entry `template` (`src/lib/ask/paths.ts:12`) so the saving shows on the usage page.
6. **Compact model output.** For the cases that need the model, replace the untyped `visual`
   in `render_answer` (`generate.ts:41`) with strict structured output: `blocks: [{t, s, i[]}]`
   with short string items. Lower `MAX_TOKENS` once evals pass. Add `cache_control` to the tool list.
7. **Share and print.** "Open as page" renders the same blocks to a static page and PDF through
   the existing `src/lib/ask/pdf-brief.ts`. This is the only place HTML is produced, and code produces it.
8. **Proof.** Each golden case gains an expected template id. Report tokens per answer before
   and after from `ask_usage_daily` grouped by path.

Order inside Phase 1: steps 1 to 11 of the learning loop, then 1B. They touch different
files except `generate.ts` and `schema.ts`, so they are built one after the other, not in parallel.

### The loop-engineer skill

The Desktop file `loop-engineering-playbook-prototype-to-product.md` is a research note, not a
skill. It mixes general rules with Interico findings. The skill keeps the rules and drops the
project findings.

Taken from the playbook:

| From | Rule in the skill |
|---|---|
| Huntley (Ralph loop) | Fresh context each turn. State lives in files. `specs/` is frozen; `fix_plan.md` is the to-do list the agent edits. Planning mode is separate from building mode. When the loop fails, fix the prompt, not the output. |
| Karpathy | Small chunks. The human verifies. Raise autonomy only as the checks prove reliable. One end-to-end slice before widening. |
| Cherny, Willison | Give the agent a way to verify its own work. Run existing tests first. Unattended runs need a sandbox. |
| Reed | Interview the owner into a spec first. No parallel agents on one codebase. |
| Beck, Osmani | Tests first. Budget for the last 30 percent. |
| Orchesh postmortem (`orchesh-build-kit/fix-kit/WHAT_WENT_WRONG.md`) | Only the decisions file decides. Every major choice is written down with the reason and how to undo it. The design files sit inside the kit. Typecheck alone is not a gate. |

Files to create (the only files written outside the repo):

```
~/Desktop/loop-engineer/
  SKILL.md                      name: loop-engineer; when to use; the five gates; the two modes
  references/playbook.md        the practitioner sections and sources, copied from the Desktop note
  references/failure-modes.md   the eight orchesh drifts as a checklist
  templates/PROMPT.plan.md      planning turn: list gaps between spec and code into fix_plan.md
  templates/PROMPT.build.md     building turn: take one item, test first, build, verify, commit, stop
  templates/fix_plan.md         the to-do list
  templates/PROGRESS.md         one line per finished turn
  templates/DECISIONS.md        choices made, the reason, how to undo
  templates/loop.sh             the loop, with a turn limit, a stop file and a gate command
```

What `SKILL.md` tells the agent to do, in order:

1. Refuse to start a loop without a frozen spec and a gate command that runs tests.
2. Planning mode: compare spec and code, write `fix_plan.md`, stop for the owner.
3. Building mode: one item per turn, test first, run the gate, commit on green, revert on red, write one line in `PROGRESS.md`.
4. Stop at every milestone for a human review. Stop on two failed turns in a row.
5. Record every major choice in `DECISIONS.md`.

Words used: loop, turn, spec, gate, verifier, backpressure, fix plan, milestone. The name
`loop-engineer` does not clash with the built-in `/loop` skill, which only repeats a prompt on a timer.

The skill is written to the Desktop only, as asked. To make `/loop-engineer` callable, the
owner copies the folder to `~/.claude/skills/`; the build does not do this by itself.

How this build uses it: Phase 1 runs as a loop. The spec is this plan, the fix plan is the
step tables, the gate is `npm run check` plus the mock evals, and each step is one turn.

## Phase 1 build steps (the first go)

Where: a new worktree `.claude/worktrees/ask-memory` on branch `feat/ask-memory`, with its
own database and port, as the chatbot build did (DB :5544, port 3100). The main tree is
shared with other sessions and has the owner's uncommitted files, so it stays untouched.
Commit on the branch only when the owner asks. Never `git add -A`.

| Step | Files | What changes | Check |
|---|---|---|---|
| 1 | `src/db/schema-ask.ts`, `src/db/migrations/0074_ask_memory_loop.sql` (via `npm run db:generate`) | New columns on `ask_memories`; `ask_eval_cases`; `summary` and `summary_through_message_id` on `ask_conversations`; `reason` on `ask_answer_feedback`; `model_value` on the changeset row table; `memory_ids` on `ask_messages`. All additive. | `npm run db:migrate` on the worktree database |
| 2 | `src/db/repositories/ask-memories.ts` and its test | `proposeMemory`, `listMemoriesForReview`, `decideMemory`, `listApprovedForPrompt(ctx, scope)`, `setMemoryEnabled`, `listMine`. Role checks through `isFirmWideAdmin` from `src/lib/auth.ts`. Access note in the header, as in `ask-question-gaps.ts`. | Scope tests: firm, client, person, cross-tenant denial |
| 3 | `src/lib/ask/memory/` (new): `capture.ts`, `recall.ts`, `format.ts`, `redact.ts` | `capture` builds a proposed row from an edit, a vote or a chat instruction. `redact` refuses PAN, DIN, Aadhaar, GSTIN and similar, reusing the format checks the data router already has. `recall` returns the firm block and the per-turn block. | Unit tests beside the code |
| 4 | `src/lib/ask/changeset/apply.ts` (`editChangesetRow`, `editRowState`) | Before the overwrite, store the model's value once in `model_value`, then call `capture`. A capture failure never blocks the edit. | Extend `ask-changesets.test.ts` |
| 5 | `src/db/repositories/ask-feedback.ts`, the feedback route, the vote buttons in `src/components/ask/` | Accept an optional reason on a down vote; a down vote with a reason calls `capture`. Add the first read function for votes. | Component test |
| 6 | `src/lib/actions/memory/index.ts`, `src/lib/actions/registry.ts`, `PICKABLE_AREAS` in `src/lib/ask/do/pick-action.ts` | `memory.save` and `memory.forget` through `defineAction`. A personal preference is saved as approved; any wider scope is saved as proposed. | `registry.test.ts` |
| 7 | `src/lib/ask/generate.ts` (`buildSystem`, history at line 201), `src/lib/ask/pipeline.ts`, `data-router/read.ts`, `do/pick-action.ts` | Firm rules join the cached block after `ASK_PLAYBOOK`. Person, client and engagement rows join the per-turn block. History becomes summary plus the last 6 turns. The memory ids used are saved on the message. | Mock-eval case: an approved rule reaches the prompt |
| 8 | `src/jobs/ask-summarise.ts` (new), `app/api/inngest/route.ts` | An Inngest job writes the rolling summary on the small model after every 6 new turns. It is not done inside the request. | Job unit test with the mock provider |
| 9 | `app/api/ask/admin/memories/route.ts`, `src/views/admin/ask/AskTeachQueue.tsx` beside `AskQuestionGaps.tsx`, a "What Ask remembers" list for each person | Review queue: approve, edit, reject, set scope. Built from existing parts (`DashSection`, `spectrum-chip`, `empty-state`, `button-variants`). No new primitive. | `npm run e2e:smoke` covers the new page |
| 10 | `tests/ask/evals/run-live.ts`, `mock-eval.test.ts`, a new `judge.ts` | Approving a rule writes an `ask_eval_cases` row. The live runner loads golden cases plus these rows. The judge scores free-text cases on the larger model. | `npm run eval:live` |
| 11 | `docs/context/STATE.md`, `docs/specs/ask-vcfo/STATUS.md`, `docs/context/notes/` (new `ask-memory.md`) | Record what was built and the migration that RDS needs. | none |

Reused, not rebuilt: `defineAction` (`src/lib/actions/types.ts:45`), rank fusion in
`src/lib/ask/retrieve.ts`, Titan embeddings (`config.ts:173`), `assertAskRole` and
`AskForbiddenError` (`src/lib/ask/access.ts`), the admin gaps page and route, the audit event
written at `changeset/apply.ts:217`, the mock provider used by `mock-eval.test.ts`.

This go covers, in order: (0) the loop-engineer skill on the Desktop, (1) the learning loop
steps above, (2) Phase 1B answer templates. The `ledger`, `agentRun` and `approvals` templates
are built with sample data now and wired to real tools in Phases 3 and 4.

Not in this go: the agent loop, connectors, agent commands, any deploy, any RDS change.

## Order and size

| Phase | Size | Outcome the owner feels |
|---|---|---|
| 1 | 1 to 2 weeks | Corrections stick. Teaching happens once. |
| 2 | 1 to 2 weeks | Multi-step requests work in one message. |
| 3 | 1 week per two connectors | "What did Zoho invoice Acme in October?" works. |
| 4 | 2 weeks | "Start GSTR-3B for Kestrel", "what is running?", "cancel it" work from chat. |
| 5 | on hold | Waits for the CS opinion. |

## Defaults chosen (change before go if wrong)

- Firm, client and agent rules need approval by `super_admin` or `admin`. Personal preferences do not.
- Client documents and identity numbers never enter a memory row.
- Memory text is data. It never authorises an action and never changes a role.
- No new vendor and no new infrastructure.

## Verification

- `npm run check` after each phase (typecheck, lint, test).
- Phase 1 by hand on `localhost:3000`: edit a proposed value on a changeset card, see a
  proposed rule in the Teach queue, approve it, ask the same thing in a new chat, and see the
  right value. Then `npm run eval:live` shows the new case and passes.
- Phase 1 tests: repository scope tests for `ask-memories` (one firm-wide, one client, one
  person, one cross-tenant denial), and a mock-eval case that asserts an approved rule reaches the prompt.
- Phase 1B: a render test per template with fixed slots; a validation test that an id no tool
  returned is refused; `mock-eval.test.ts` asserts the expected template per golden case and
  zero provider calls on the no-model path; by hand, ask "what is overdue?" and "show Kestrel"
  and compare the cards with LCC's; read tokens per answer on `/app/admin/ask-vcfo/usage`.
- Skill: `ls ~/Desktop/loop-engineer`, `bash -n templates/loop.sh`, and read `SKILL.md` front matter.
- Phase 2: a mock-mode test that a run pauses at `waitForEvent`, resumes on approve, and cancels on timeout.
- Phase 4: on the mock portal only, start a run from chat, see it in the control room, pause, resume and cancel.
- Migration `0074` is additive. Apply on RDS (both databases, `npm run db:migrate-demo:prod` too) only when the owner says so.
