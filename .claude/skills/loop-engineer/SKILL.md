---
name: loop-engineer
description: Builds a product from a frozen spec with an agent that works in a loop, one small verified item per turn, fresh context each turn, all state in files, cost and safety limits, and a human review at each milestone. Use when the user says "loop engineer", "run a build loop", "Ralph loop", "build this unattended", "keep building until done", "keep going, do not stop until everything is done", "overnight build", or asks to turn a prototype, spec or plan into a product step by step. Not for repeating one prompt on a timer (that is the built-in /loop) and not for a single small edit.
---

# Loop engineer

An agent builds in a loop. Each turn starts fresh, reads state from files, does one small item,
proves it with a gate, commits, and stops. The human freezes the spec, trusts the gate step by step,
and reviews at milestones.

```
            ┌──────────── one turn (fresh context) ────────────┐
 spec ─▶ plan│ read state ▸ smoke test ▸ 1 item ▸ test first ▸   │─▶ commit ─▶ next turn
 (frozen)    │ build ▸ gate green? ▸ tick passes ▸ log learning │      │
             └──────────────────────────────────────────────────┘      ▼
                                                    milestone done ▸ evaluator ▸ human review
```

## Words
| Word | Meaning |
|---|---|
| Spec | Frozen requirements in `specs/`. The loop reads, never edits. |
| Fix plan | `loop/fix_plan.json`. Items with a `passes` flag. JSON, because models overwrite Markdown lists more easily. |
| Turn | One fresh agent session: one item, one gate run, one commit. |
| Gate | Command that must pass before a commit: typecheck, lint, tests, and an end-to-end check for UI. |
| Smoke test | The gate run at the start of a turn, to catch what the last turn broke. |
| Evaluator | A separate, skeptical agent that tests the running app at a milestone. Builders overrate their own work. |
| Breaker | An automatic stop: no progress, same error, budget hit, turn limit. |
| Decisions | `loop/DECISIONS.md`: every major choice, reason, how to undo. |
| Learnings | `loop/LEARNINGS.md`: gotchas found, so the next fresh turn does not repeat them. |

## The rules
1. Freeze the spec before the loop starts.
2. Build the verifier before the generator: tests from acceptance criteria come first.
3. One item per turn, fresh context, commit only on green.
4. All state lives in files in the repo, never in the agent's memory.
5. Tests are locked. A turn may add tests, never weaken or delete one to get green. Weakened tests hide broken features.
6. No placeholders or stubs. A stub passes a shallow test and leaves the work undone.
7. A human reviews every milestone. Autonomy grows only as the gate earns trust.

## Before the loop
| Check | If missing |
|---|---|
| Approved spec in `specs/` | Interview the owner one question at a time (multiple choice). Write the spec. Stop for approval. |
| Prior work researched | Run `research-first`: existing libraries, SDKs, MCP servers, UI references. Record choices in DECISIONS.md. |
| Taste written down (UI work) | Run `taste-keeper`. TASTE.md and design files go into the repo; the build prompt names them. |
| A gate that runs real tests | Write the first milestone's tests from the acceptance criteria. Typecheck alone is not a gate. |
| Spec and prototype disagree | List differences under `owner_must_choose`. The owner chooses. |
| Isolated branch or worktree | `git worktree add ../app-loop -b loop/<name>`. One loop per working tree. |
| Clean working tree | Commit or stash first, so every loop change is reviewable. |

## Planning mode
Prompt: `templates/PROMPT.plan.md`. No product code, no commits.
1. Read specs, DECISIONS.md, LEARNINGS.md, TASTE.md.
2. Read the code. Search before assuming something is missing.
3. Write `loop/fix_plan.json`: every gap between spec and code as small items.
   - Size: one item fits one context window. "Add a column and its API" is right; "build the dashboard" is too big.
   - Each item has `done_means` (the contract) and `test` (file and what it proves).
   - UI items include a browser check in `done_means`.
   - Order: one thin end-to-end slice first. Group into milestones.
4. Stop and show the plan to the owner as a short table.

If the plan drifts from reality later, delete it and plan again; it is cheap to regenerate.

## Building mode
Prompt: `templates/PROMPT.build.md`. Runner: `templates/loop.sh`.
1. Read fix_plan.json, PROGRESS.md, DECISIONS.md, LEARNINGS.md, AGENTS.md.
2. Smoke test: run the gate. If red, this turn only makes it green.
3. Take the first item with `passes: false`. Only one.
4. Search the code (use subagents for searching) before writing anything new.
5. Write or extend the item's test. See it fail.
6. Build the smallest complete change that passes. Stay inside the spec.
7. Run the gate.
   - Green: commit naming the item, set `passes: true`, add a line to PROGRESS.md.
   - Red after two tries: revert, write what failed in the item's `notes`, stop.
8. New gotcha → LEARNINGS.md. Major unspecified choice → DECISIONS.md.
9. End with one status line: `STATUS: PROGRESS | DONE | BLOCKED | NEEDS_OWNER`.

## Milestone review
When a milestone's items all pass, the loop stops and tags it (`git tag m1-green`). Then:
1. Run the evaluator (`templates/PROMPT.review.md`) in a fresh session. It runs the app, tests it like
   a real user (browser for UI), checks TASTE.md and `design-rules`, and scores against the spec.
2. Evaluator findings become new items.
3. The owner reviews and sets the milestone `reviewed: true`. Only then does the loop continue.

## Status answers
The owner often asks "is it done", "what is left", "how long" and "what do you need from me".
Answer from the files, not from memory. Run `MODE=status ./loop/loop.sh` (no agent call, no cost).
Then give one table and nothing else:

| Field | Source |
|---|---|
| Done / left | Count of `passes` in fix_plan.json |
| Next item | First item with `passes: false` |
| Blocked | Open items that have `notes` |
| Needed from owner | `owner_must_choose`, secrets, approvals, a milestone review |
| Time left | Items left × average turn time from PROGRESS.md. Label it "estimate". |
| Deployed | Commit on the live server compared with the last green tag. Write "not checked" if you did not check. |

"Built" and "deployed" are two different answers. Give each one with its evidence.

## Deploy handoff
The loop does not deploy. After the owner sets `reviewed: true`, give the owner this table:

| Field | Content |
|---|---|
| Tag to deploy | For example `m1-green` |
| Database changes | Migrations in this tag, and if each one can be undone |
| Secrets needed | Names only, never values |
| Command | The deploy command from AGENTS.md |
| Undo | The command that returns to the last deployed tag |

The owner deploys, or approves the deploy in an interactive session. Then add the deployed tag to PROGRESS.md.

## Automatic stops (breakers)
| Condition | Why |
|---|---|
| Milestone finished | Human review before widening. |
| 2 turns in a row end red | Prompt or spec is wrong. Fix that, not the output. |
| 3 turns with no new commit | Stuck or looping. |
| Status BLOCKED or NEEDS_OWNER | Needs a person. |
| Budget or turn limit reached | Costs stay predictable. |
| Item needs a secret, deploy, payment or destructive command | Owner's job. |
| `loop/STOP` file exists | Owner's off switch. |

DONE is trusted only when every item in fix_plan.json has `passes: true` too. One signal alone is not enough.

## Safety for unattended runs
- Run in a worktree, container or sandbox with no production credentials.
- Prefer `--permission-mode auto` over skipping permissions; skipping lets the agent run anything you could.
- The loop never deploys, never migrates a shared database, never pushes to main.
- Set `MAX_TURNS`, `MAX_BUDGET_USD` (per turn) and `TOTAL_BUDGET_USD` in loop.sh.
- A loop on a laptop stops when the laptop sleeps. For a run that must continue with the lid closed,
  use a cloud session or a server. The same breakers apply there.

## Autonomy is a slider
Start with a review after every turn. Move to review per milestone once the gate has caught real
mistakes and let none through. Move back the moment it misses one.

## Set up in a repo
```bash
SK=~/.claude/skills/loop-engineer/templates      # second account: ~/.claude-account2/skills/...
mkdir -p loop specs && cp $SK/* loop/ && mv loop/AGENTS.md . && chmod +x loop/loop.sh
echo "loop/logs/" >> .gitignore      # turn logs stay out of commits
# Edit AGENTS.md (how to build and test) and set SPEC_PATH in loop/PROMPT.*.md
GATE="npm run check" MODE=plan  ./loop/loop.sh                 # writes loop/fix_plan.json
GATE="npm run check" MODE=build MAX_TURNS=5 ./loop/loop.sh     # up to 5 items
MODE=review ./loop/loop.sh                                     # evaluator at a milestone
MODE=status ./loop/loop.sh                                     # done / left table, no agent call
```
In an interactive session, follow "Building mode" by hand for one item and stop.

## More
- `references/failure-modes.md`: read before the first turn and at every milestone.
- `references/playbook.md`: practitioners' reasoning and sources.
- Output to the user: visual and short. Progress as a table, plan as a table, no long text.
  Write ASD-STE100 simple English: 20 words or fewer per sentence, active voice, one word per thing.
