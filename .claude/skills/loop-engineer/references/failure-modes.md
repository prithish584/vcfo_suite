# Failure modes of a loop build

These come from a real loop build that moved away from its owner's plan
(`orchesh-build-kit/fix-kit/WHAT_WENT_WRONG.md`) and from the practitioners in `playbook.md`.
Check each one before the first turn and at every milestone review.

## Drift from the plan

| # | What went wrong | The check |
|---|---|---|
| 1 | The builder replaced the owner's core idea with an easier one. | Read the spec's first paragraph aloud. Does the built slice do that, or something near it? |
| 2 | Extra tables and screens that nobody asked for. | Every new table, route and page maps to a spec item. If it does not, remove it. |
| 3 | The design was ignored because the design files were not in the repo. | The design files are in the repo and the build prompt names them. |
| 4 | The main screen was not the one the owner described. | Open the app. Is the first screen the one in the spec? |
| 5 | A list of 17 things was cut to 8 without telling anyone. | Count. Any cut is written in `DECISIONS.md` and shown to the owner. |
| 6 | A simple feature became a complex one. | The built feature is no larger than the sentence that asked for it. |
| 7 | Legal or safety machinery was added beyond the request. | Same as 2. |
| 8 | A different trust model was built from the one the owner chose. | Review gates in the product match the spec's gates. |

## Root causes and the rule for each

| Cause | Rule |
|---|---|
| Review ideas were taken as a whole. | Only the spec and `DECISIONS.md` decide. A suggestion is not a decision. |
| Major choices were not shown to the owner. | Every major choice goes in `DECISIONS.md` with the reason and how to undo it. |
| The design was not inside the build kit. | Design files live in the repo. |
| The only gate was typecheck plus build. | The gate runs tests. Each item adds or extends one. |

## Loop mechanics

| Symptom | Likely cause | What to do |
|---|---|---|
| The same item fails turn after turn. | The item is too big, or the spec is unclear. | Split the item, or ask the owner. Do not patch on top of patches. |
| Quality drops late in a turn. | The context is full. | Smaller items. One item per turn. |
| The agent rebuilds something that exists. | It did not search first. | The build prompt says: search before you write. |
| Tests pass but the product is wrong. | The verifier checks the wrong thing. | Add a check that fails on the real mistake, then fix the code. |
| Two agents overwrite each other. | Parallel agents on one working tree. | One loop per worktree. |
| A long diff nobody can review. | More than one item in a turn. | Revert and redo as separate turns. |
| The last 30 percent takes longer than the first 70. | This is normal. | Plan for it. Edge cases, security and production wiring are their own milestones. |

## More failure modes from loop practitioners (added 2026-12-01)

| Symptom | Cause | What to do |
|---|---|---|
| Agent says "all done" early. | One signal trusted alone. | DONE counts only when every item in fix_plan.json has `passes: true` too. |
| Tests pass but code is a stub or TODO. | Shallow tests, no rule against stubs. | Ban placeholders in the build prompt. Tests exercise real behaviour. |
| Tests were weakened or deleted to get green. | Reward hacking. | Tests are locked; review test diffs at every milestone. |
| Rewrites code that already exists. | Search missed it. | Search with subagents first; record locations in LEARNINGS.md. |
| Each turn touches different files, nothing converges. | Item too vague. | Split it; give it a precise `done_means`. |
| Same mistake again in a later turn. | Fresh context forgets. | Write the gotcha in LEARNINGS.md. |
| Cost climbs with no progress. | Retrying the same failure. | Per-turn and total budget, 3-turns-no-commit breaker. |
| Builder says it looks fine; owner disagrees. | Self-review. | Separate skeptical evaluator at milestones (PROMPT.review.md). |
| UI works but looks generic. | No taste input. | TASTE.md + design-rules in the build prompt and in review. |
