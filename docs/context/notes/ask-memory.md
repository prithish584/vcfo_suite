# Ask VCFO memory and the learning loop

Built 29 Nov 2026 on `feat/ask-memory`. Not deployed. Migration `0074_ask_memory_loop`.
The plan is `docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md`; what was built differently is in
`docs/specs/ask-vcfo/MEMORY-DECISIONS.md`.

## What it is

Before this, every mistake of the chat became a code change. Now a correction becomes a short
sentence in the table `ask_memories`. A firm admin approves the sentence once, and from then on
the chat reads it before it answers, before it picks an action and before it reads a document.

```
correction  ->  proposed row  ->  admin approves on Teach  ->  rule is in every prompt
                                        |
                                        +-> optional test question -> ask_eval_cases -> eval runner
```

A memory is text for the model to read. It never grants a permission and never changes a role.

## Where the code is

| Part | File |
|---|---|
| Pure rules: draft, key, format for the prompt, chat command patterns | `src/lib/ask/memory/memory.ts` |
| Capture from an edit or a vote | `src/lib/ask/memory/capture.ts` |
| Chat: remember, list, forget, recall | `src/lib/ask/memory/chat.ts` |
| Conversation summary | `src/lib/ask/memory/summary.ts`, `src/jobs/ask-summarise.ts` |
| Repository (the only file that touches the tables) | `src/db/repositories/ask-memories.ts` |
| Tables | `askMemories`, `askEvalCases` in `src/db/schema-ask.ts` |
| Teach page | `src/views/admin/ask/AskTeachQueue.tsx`, route `/app/admin/ask-vcfo/teach` |
| Teach API | `app/api/ask/admin/memories/route.ts` (GET, PATCH) |
| Eval runner and judge | `tests/ask/evals/run-taught-live.ts`, `tests/ask/evals/judge.ts` |

## Scopes

The scope of a row comes from which columns are filled (`scopeOfRow`).

| Scope | Columns filled | Who it applies to | Needs approval | Most rows in one prompt |
|---|---|---|---|---|
| me | `profile_id` | That person only | No, it applies at once | 15 |
| project | `engagement_id` | Staff who can reach that project | Yes | 20 |
| agent | `agent_id` (a catalog task id) | Runs working as that specialist | Yes | 20 |
| firm | none of the three | All staff | Yes | 40 |

The agent scope is a specialist's playbook (Phase 4 D3): rows whose `agent_id` is a task id in
`src/lib/assist-agents/catalog.ts`. Helpers are in `src/lib/ask/memory/specialist.ts`.

## Who may do what

| Action | Client | Intern, manager | Admin, super admin |
|---|---|---|---|
| Keep, list and forget own notes | Yes | Yes | Yes |
| Propose a project or firm rule | No | Yes | Yes |
| See the Teach queue, approve, reword, reject, switch off | No | No | Yes |
| Have firm rules in the prompt | No | Yes | Yes |
| Have project notes in the prompt | No | Only for a project they can reach | Yes |

The repository enforces every row of this table (`assertReviewer`, `assertEngagementAccess`,
the client checks in `proposeMemory` and `listMemoriesForPrompt`). The API route checks the
admin role too.

## The three capture points

| Point | What starts it | Code | Scope of the proposal |
|---|---|---|---|
| Edited value | A person changes a value the chat proposed on a review card. Only the first edit of a row counts; the chat's own value is kept in `ask_changeset_rows.model_value`. | `captureEdit`, called from `src/lib/ask/changeset/apply.ts` | project when the card has one, else firm |
| Thumbs down with a reason | A staff member votes down and types why. `PATCH /api/ask/feedback` saves the reason on the vote, once, and links the vote to the proposal. | `captureVote` | project when the conversation has one, else firm |
| Taught in chat | A message that starts with "remember that", "from now on", "note that", "always" or "never" and is not a question. | `teachingFrom`, `rememberAnswer` | "for the whole firm" gives firm, "for this project" gives project, anything else gives me |

Capture never throws. A failure to save a proposal must not stop the edit or the vote.
A client's edit or vote proposes nothing. A client's "remember that ..." is always a personal note.

## Thumbs up and thumbs down (Dec 2026, migration `0090_ask_feedback_review`)

The answer card shows two buttons only: thumbs up and thumbs down. There is no "Helpful?" label.
A staff thumbs down opens one optional box, "What was wrong?". The vote now saves the whole answer
as shown (tables too), the project of the conversation (`engagement_id`), and `audience` (staff or
client). The Claude model is never retrained; the app learns in two ways.

| Vote | What happens | Code |
|---|---|---|
| Thumbs up (staff) | The answer becomes an example. When staff ask a similar question, up to 3 liked answers go into the prompt after the cached block, with a heading that says to copy the shape only, never the figures. | `src/lib/ask/memory/examples.ts`, `recallLikedExamples` in `chat.ts`, `listLikedForPrompt` |
| Thumbs down | It waits on Teach > Thumbs down. An admin writes the rule (approved at once, with an optional test question), or dismisses it. A typed reason still proposes a rule at once, and the vote links to it, so it is one item. | `app/api/ask/admin/feedback/route.ts` |
| Client vote | Saved and shown to admins. It never guides an answer. | `audience = 'client'` |

Scoping of examples:

- A client never gets examples, and a client's vote is never one.
- In a project's chat: that project's liked answers and the ones with no project. Elsewhere: the
  ones with no project only. A project the person cannot reach counts as no project.
- With client data off (`ASK_CLIENT_DATA_ENABLED=false`) no example is sent.
- An answer that holds a PAN, Aadhaar, passport number or DIN is never used.
- Matching is by shared words in code (two words and half the shorter question). No model call.
- Teach > Thumbs up lists liked answers; "Stop using" sets `review_status = 'dismissed'`.
- `ASK_LIKED_EXAMPLES=off` turns examples off everywhere.

## The Teach page

`/app/admin/ask-vcfo/teach`, linked from Question gaps. Five tabs: To review, Thumbs down,
Thumbs up (see above), Rules in use and Turned down.

| Tab | What the admin can do |
|---|---|
| To review | Reword the sentence as a general rule, tick "Use for the whole firm" on a project row, add a test question with what a right answer says, then Approve or Turn down. |
| Rules in use | Switch a rule off or on. |
| Turned down | Approve after all. |

The page never shows who proposed a row. A rule turned down stays turned down: the same sentence
proposed again updates the same row and does not come back to the queue.

## Chat commands

Code reads these in the pipeline before any model call. The answer path is `memory_local`.

| The person types | What happens |
|---|---|
| "Remember that I want dates as 5 Dec 2026" | Saved as a personal note. It applies at once. |
| "Always attach the NOC for the whole firm" | Sent to the firm admins as a firm rule. |
| "Remember that this client signs in blue ink for this project" | Sent to the firm admins as a project rule. With no project named or on screen it becomes a personal note. |
| "What do you remember?" / "show my notes" | Lists the person's own notes, oldest first, numbered. |
| "Forget 2" | Removes note 2 from that list. |
| "Forget everything" / "forget all" | Removes all of the person's own notes. |

Firm and project rules are not listed or removed in chat. They are managed on the Teach page.

## Recall, and the saved-answer cache

`recallMemories(ctx, engagementId)` returns two pieces of text.

| Piece | Holds | Where it goes |
|---|---|---|
| `stable` | Firm rules, oldest first | Inside the cached system block of the answer prompt, the action picker's prompt, and the document reader's prompt |
| `turn` | Project and personal notes | After the cached block of the answer prompt |

The ids of the rows used are saved on the answer in `ask_messages.memory_ids`.

| Step | What it reads | Code |
|---|---|---|
| Answer | Firm rules, project notes, personal notes | `src/lib/ask/pipeline.ts`, `src/lib/ask/generate.ts` |
| Action picker | Firm rules only | `src/lib/ask/do/pick-action.ts` |
| Document reader | Firm rules, and project notes when the run already has a project. Never personal notes. | `src/lib/ask/do/run-context.ts` fills `deps.rules` once per run; `src/lib/ask/data-router/read.ts` adds it under "What this firm taught you about reading its papers:" |

The saved-answer cache is shared between people, so two rules keep it honest:

1. A firm rule changes the knowledge version. The cache key gets `+m<mark>`, where the mark is a
   hash of the firm rules text (`firmVersion`). An answer saved before a rule was approved is not
   reused after it.
2. A personalised answer skips the shared cache. When `turn` is not empty (the person has notes,
   or the project has notes), the answer is neither looked up in the cache nor saved to it.

With no rules the prompts are byte for byte what they were before, so the prompt cache still
hits. Tests beside each file check this.

## The conversation summary

A question carries its last 6 turns (`HISTORY_TURNS`), each cut to 1200 characters. Older turns
reach the model as a summary of at most 1200 characters, stored on `ask_conversations.summary`.

- The pipeline queues the job after an answer when `summaryDue` says so (more than 6 turns, and
  then every few turns). It never runs inside the request.
- The job is `ask-summarise` in `src/jobs/ask-summarise.ts` (Inngest, debounced 20 seconds per
  conversation). Without Inngest it runs in-process after the answer.
- It uses the guard model, masks identity numbers on the way in and on the way out, and records
  its spend under the path `summary`.
- With client data off (`ASK_CLIENT_DATA_ENABLED=false`) the summary is neither sent nor written.

## The eval runner

`npm run eval:taught:live` asks every active test question again against the real models with the
firm rules in the prompt. A judge model (`judge.ts`) returns pass or fail with one reason. The
result is saved on the case (`last_result`, `last_run_at`). The script exits with 1 when a case
fails.

- It needs `DATABASE_URL` and a model provider. It costs tokens. Run it before a release, never in CI.
- It tests the rule and the prompt only. Tools and retrieved documents are left out.
- A case is skipped when its rule is switched off or no longer approved.
- An unclear reply from the judge counts as a fail.

## Two rules that never bend

1. **A memory never grants a permission.** Rows are text. Role filters, `AuthContext` scoping
   and each action's own schema decide what may happen. The firm block's heading says so to the
   model as well.
2. **A memory never holds an identity number.** `draftMemory` refuses text with a PAN, Aadhaar,
   passport number or DIN, in chat and on the Teach page. An edit on a sensitive row, or one whose
   values hold such a number, proposes a sentence that names the field and keeps no values.

## Gotchas

- Playbooks: an Ask agent run works as a specialist when the caller passes `agentId` to
  `startAgentRun` or the request names exactly one catalog form (`pickSpecialist`, code only). The id
  is kept in the run state as `specialist`; `recallMemories(ctx, engagementId, agentId)` and
  `memory_search` then read that agent's approved rows and no other agent's, and `memory_propose`
  may propose scope `agent` for the run's own id only (still `proposed`, source `agent`). An unknown
  id is never stored or read (`isSpecialistId`). The plain chat answer, Do and the T3 field resolver
  read no playbook. On Teach, "Rules in use" filters by agent and takes a rule typed by hand (POST,
  approved at once, source `manual`); an agent proposal can be kept or widened to the firm.
- The source `manual` exists, but there is no screen or route to add a rule by hand. A firm admin
  can type "always ... for the whole firm" in chat and then approve it on Teach.
- The same sentence in the same scope is one row (unique on kind, person, project, agent, key).
  Teaching it again updates the row and raises `version`. Approving a reworded rule that already
  exists in that scope returns 409 "That rule already exists in this scope."
- "Always ..." and "never ..." at the start of a message are read as teaching, with no model call.
  A message that ends with a question mark is not.
- The numbers in "forget 2" follow the list as it is now, oldest first. Ask for the list again
  after forgetting one.
- Firm rules are sent oldest first so that adding a rule keeps the start of the cached block.
  Rewording or switching off an old rule changes the block and the cache is written again once.
- The rule limits cut the newest rows: past 40 firm rules, the newest ones are not sent. Switch
  old rules off rather than adding more.
- A person's own notes, or notes on the project, turn the shared saved-answer cache off for that
  person or project. This is by design, and it means more model calls for them.
- The action picker and the document reader read the rules at the start of a run. A rule approved
  while a run is going applies from the next run.
- The reader's rules use the project already on the run row. A new chat run has no project until
  it is locked to one, so its first read sees firm rules only. A SharePoint or drop run that
  starts with a project sees the project notes too.
- The reader still lists only values printed in the document. A rule can help it name a document
  type or a label; it cannot make it invent or change a value, because code drops any value that
  is not in the text.
- Only value edits on a review card are captured. Changing a labour sheet's state is not.
- A vote takes a reason once. A second reason on the same vote is refused with 404.
- Tests that reach the action picker or a run context must mock
  `@/db/repositories/ask-memories`. Without the mock the recall tries the real database, logs
  "[ask-memory] recall failed" and carries on with no rules.
