# Loop engineering playbook: from prototype to product

How leading AI practitioners turn a prototype into a real product using an agent that builds in a loop.

Written 2026-11-29. The practitioner sections are based on web research. Most of the details come from secondhand summaries of talks and posts, not the originals, so treat the wording as paraphrase and check the linked sources before quoting anyone.

## The short version

1. Freeze the spec before the loop starts.
2. Build the verifier (tests, screenshot checks) before the generator.
3. One small task per loop turn, with a fresh context, and a commit at the end.
4. Keep all state in files in the repo, never in the agent's memory.
5. Put a human at the gates. None of the people below recommend zero human review for a production product.

## Andrej Karpathy

Source: YC AI Startup School talk, June 2025 ("Software Is Changing (Again)").

- The human verifies and the AI generates. Make that loop as fast as possible.
- Keep the AI on a tight leash: small chunks, never a 1000-line diff that nobody can check.
- Autonomy is a slider. Raise it only as the checks prove reliable.
- There is a large gap between a working demo and a reliable product.

Applied to this project, his approach (inferred, not his words) would be:

1. Build the smallest end-to-end slice first: one role, one flow, a real database, deployed. Not every screen.
2. Write the tests and screenshot checks from the spec first. The loop is only as good as its checker.
3. One story per loop turn: build, test, commit. On failure, revert instead of patching on top of patches.
4. Review at gates. He argues against full autonomy.
5. Look at real data: get answers from a real customer before building much.
6. Widen only after the slice works.

## Geoffrey Huntley (the Ralph loop)

This is the original "loop engineering" technique.

- The whole loop is one line: `while :; do cat PROMPT.md | claude-code ; done`
- Every turn starts with a fresh context. State lives in the repo.
- `specs/` holds frozen requirements. `fix_plan.md` is the to-do list the agent edits.
- One task per loop turn. Tests provide the backpressure.
- Planning mode (list the gaps between spec and code) is separate from building mode.
- The loop fails in predictable ways, so fix the prompt, not the output.

## Boris Cherny and Anthropic (Claude Code)

- The workflow is explore, plan, code, commit.
- Give the agent a way to verify its own work, such as tests or a browser check. Secondary sources report this improves quality two to three times; I could not confirm that figure against a primary source.
- The context window fills fast, and quality drops as it fills.

## Simon Willison

- An agent is tools running in a loop toward a goal. The skill is designing the tools and the loop.
- Use red/green TDD, and run the existing tests first.
- Vibe coding is prototype grade. Production code needs review.
- Unattended mode needs a sandbox, because an agent with a shell can do anything you can.

## Harper Reed

- Have an LLM interview you, one question at a time, until you have a spec.
- Turn the spec into `prompt_plan.md` and `todo.md`, then execute and tick items off.
- Do not run parallel agents on one codebase: "the merges are horrific."

## Addy Osmani

- AI gets you about 70% of the way quickly. The last 30% (edge cases, security, production integration) takes longer than the first 70% and needs engineering judgment.

## Kent Beck

- TDD matters more with agents, because tests correct what the agent misunderstood.
- Agents lack taste. The human supplies the vision and the task breakdown.

## Steve Yegge

- The work shifts from writing code to orchestrating agents around a shared task graph (his tools are Beads and Gas Town). I found only podcast descriptions, so how those tools work is unconfirmed.

## Anthropic: long-running agent harnesses (added 2026-12-01)

Source: [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- A first "initializer" session sets up the environment, a progress file, the first commit, and a full feature list.
- The feature list is JSON and every feature starts failing. Coding sessions only flip `passes`. Models are less likely to overwrite JSON than Markdown.
- Each session: read git log and progress, run a basic end-to-end test first, take one feature, commit, update progress.
- Test like a human user in a browser. Unit tests and curl alone missed broken features.

Source: [Harness design for long-running application development](https://www.anthropic.com/engineering/harness-design-long-running-apps)
- Planner, generator, evaluator. Agents overrate their own work, so a separate skeptical evaluator tests the live app.
- Agree on what "done" means before building (a contract). This skill puts it in each item's `done_means`.
- Taste criteria (design quality, originality, craft) were weighted to avoid generic "AI slop".
- A full harness run cost far more than a solo run (reported about $200 vs $9), so use the evaluator at milestones, not every turn.

## Ralph tooling (added 2026-12-01)
- Official Claude Code ralph-loop plugin: a Stop hook feeds the same prompt back in one session; `--max-iterations` is the main safety. Not fresh context each turn. [README](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/ralph-loop)
- [ghuntley/how-to-ralph-wiggum](https://github.com/ghuntley/how-to-ralph-wiggum): `specs/`, disposable plan, short AGENTS.md (how to build/test only), plan vs build prompts, no placeholders, LLM-as-judge tests for subjective criteria.
- [snarktank/ralph](https://github.com/snarktank/ralph): `prd.json` with `passes`, append-only learnings, item sizing (one item fits one context window), browser checks for frontend items.
- [frankbria/ralph-claude-code](https://github.com/frankbria/ralph-claude-code): circuit breakers (no file changes, same error repeated), rate limits, exit needs two signals.
- Failure catalog: [FutureAGI on Ralph loop failures](https://futureagi.com/blog/ralph-loop-production-failure-modes/)

## Claude Code headless flags used by loop.sh
`-p`, `--output-format json` (gives `total_cost_usd` and `result`), `--max-budget-usd`, `--permission-mode auto`, `-w/--worktree`. [Headless docs](https://code.claude.com/docs/en/headless)

## Sources

- [Latent Space: Karpathy talk notes](https://www.latent.space/p/s3)
- [Hugging Face: What's Software 3.0?](https://huggingface.co/blog/fdaudens/karpathy-software-3)
- [Geoffrey Huntley: Ralph Wiggum as a "software engineer"](https://ghuntley.com/ralph/)
- [The Ralph Playbook](https://claytonfarr.github.io/ralph-playbook)
- [DreamHost: The Ralph Wiggum Loop, From First Principles](https://www.dreamhost.com/blog/ralph-wiggum/)
- [Pragmatic Engineer: What is loop engineering](https://newsletter.pragmaticengineer.com/p/what-is-loop-engineering)
- [Claude Code docs: best practices](https://code.claude.com/docs/en/best-practices.md)
- [Anthropic engineering: Claude Code best practices](https://www.anthropic.com/engineering/claude-code-best-practices)
- [InfoQ: Claude Code creator workflow](https://www.infoq.com/news/2026/01/claude-code-creator-workflow)
- [Simon Willison: Designing agentic loops](https://simonwillison.net/2025/Sep/30/designing-agentic-loops)
- [Simon Willison: Agentic Engineering Patterns](https://simonwillison.net/guides/agentic-engineering-patterns/)
- [Harper Reed: My LLM codegen workflow atm](https://harper.blog/2025/02/16/my-llm-codegen-workflow-atm/)
- [Addy Osmani: The 70% Problem](https://addyosmani.com/agentic-engineering/the-70-percent-problem/)
- [Addy Osmani: My LLM coding workflow going into 2026](https://addyosmani.com/blog/ai-coding-workflow/)
- [Kent Beck](https://kentbeck.com/)
- [o11ycast: Augmented coding with Kent Beck](https://www.heavybit.com/library/podcasts/o11ycast/ep-80-augmented-coding-with-kent-beck)
- [Software Engineering Daily: Gas Town, Beads, and Steve Yegge](https://softwareengineeringdaily.com/2026/02/12/gas-town-beads-and-the-rise-of-agentic-development-with-steve-yegge/)
