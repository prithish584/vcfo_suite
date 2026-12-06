---
name: research-first
description: Researches prior work before anything is built. Finds open-source repos, official SDKs and MCP servers, community experience, and how real apps solved the same UI, then plans with the user's taste. Use at the start of any new feature, integration, screen, product idea or tool choice, and whenever the user says "research first", "prior art", "existing solutions", "who already built this", "is there an MCP for X", "add Zoho (or any service) to my app", "how do other apps do this", "find references", "what can I get for free", "is there a best way to do this" or "don't reinvent". Use it even when the user only says "build X" and X is something others have likely built.
---

# Research first

Most things have been built before. Find who did it, learn from them, then build something better.
This saves days of work and gives the user ideas they would not get from a blank page.

```
 0 FRAME ─▶ 1 CODE PRIOR WORK ─▶ 2 UI REFERENCES ─▶ 3 TASTE ─▶ 4 OPTIONS ─▶ 5 BUILD + VERIFY
                                                      ▲                            │
                                                      └─── "not like me" ──────────┘
```

Skip steps that do not apply (no UI → skip 2). If the user says "skip research", go straight to 4.

## 0. Frame
Write three lines: what is being built, who uses it, what "done" looks like.
If something is unclear, ask one question at a time. Offer multiple-choice answers, because they are
faster for the user than open questions.

## 1. Code prior work
Search in this order and stop early when a strong answer appears. Send independent searches in one turn.

1. This repo and the user's other repos: is part of it already built?
2. The vendor: official SDK, official API docs, official MCP server.
3. MCP registries: official registry API, then Glama.
4. Package registries: npm, PyPI.
5. GitHub search with qualifiers (recent, has stars, not archived).
6. Community experience via the `agent-reach` skill: Reddit, Hacker News, X, blogs.
   Look for what broke for people and what they wish existed.

Exact URLs and query recipes: `references/sources.md`.

Check each candidate is alive: last push date, open issue count, license. A dead repo with many stars
is a trap.

Check the cost of each candidate: free tier and its limits, price per month, and the cost to host it.
Write "not found" if the price is not public.

Give each candidate a verdict:
- **adopt**: use as-is
- **extend**: fork or wrap it
- **build**: write our own, but borrow ideas from it

For a big landscape question (many competitors, market scan), hand off to the `deep-research` skill.

## 2. UI references
Find at least 3 real products that solved the same UI problem before proposing any UI. Without
references the design falls back to generic AI defaults.

- Start with open sources that need no login: component.gallery, shadcn blocks, public design systems
  (list in `references/sources.md`).
- Search the `ui-ux-pro-max` data for the pattern (`--domain ux`, `--domain landing`).
- Open live apps in the browser and take screenshots when possible.
- Use Mobbin or Page Flows only if the user is logged in.

For each reference keep: product name, URL, the pattern it uses, why it works, one thing to steal.

## 3. Taste
Run the `taste-keeper` skill: read TASTE.md and say the user's taste back in 3 lines. Wait for "yes".

## 4. Options
Use the `frontend-design` skill's method for UI: plan the direction, then review it against the brief.
Show 2 or 3 options as ASCII sketches in chat. For each: which reference it borrows from, and the
trade-off in one line. Recommend one. Include at least one bold option, because the first obvious idea
is usually what every AI produces.

## 5. Build and verify
- Build the smallest working piece.
- Prove it works with evidence: test output, command output, or a screenshot.
- Compare with the references, TASTE.md and the `design-rules` skill. Fix and repeat.
- Show the user only when it passes.
- For a multi-step build from a spec, hand off to the `loop-engineer` skill.

## Evidence
Every claim about a repo, tool or app gets a link. If a search finds nothing, say "not found" and what
was searched. Never fill gaps with guesses, because a confident wrong link costs the user more than a gap.

## Output
Talk in visuals in chat: tables, ASCII sketches, short lines, simple English. No artifacts unless asked.
Templates: `references/output.md`. Full worked example: `references/example-zoho.md`.
