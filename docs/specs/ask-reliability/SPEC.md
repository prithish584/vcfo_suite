# Ask VCFO fixes — plan

## Do this today (no code, unblocks Acumatica)
1. A firm admin adds **Nizamuddin@sbcllp.in** (Project lead) and **satishkumar.g@sbcllp.in** (Manager) on the **Firm people** page.
2. Use a **different client email**. `abdulfarhathmohd@gmail.com` already has an account, so the card fails on Save.
3. Start a **New chat**, then ask again to create the Acumatica client and project.

## Problems, highest priority first

| # | Problem you saw | Real cause | Fix |
|---|---|---|---|
| 1 | "Fill all" stalls (stuck at 71 of 400 files), then "answer could not be loaded" and "Ask VCFO is unavailable" | Production has no Inngest. The 400-file read runs inside the web server, App Runner slows it to almost zero and can restart the server. | Stage A: make it fail safely. Stage B: turn on Inngest. |
| 2 | Card fails, then the bot says "failed, no reason" | The real error ("email already has an account") is dropped before the bot sees it, and the email is only checked on Save. | Pass the error to the bot; check the email before the card is shown. |
| 3 | Bot says "I can't create staff accounts" | The invite-staff card exists but is locked away from the bot (tier T4), and the create-client text tells the bot to refuse. | Let the bot prepare an invite card (admins only, still needs your Accept). |
| 4 | Same question asked again (investing / name only); "foreign" vs "domestic" flips | Those two card fields are never described to the bot, so your answer is not carried over. | Describe both fields; carry earlier answers into the next card. |
| 5 | Questions are buried at the bottom of long answers | No rule puts the question first. | Rule: question or blocker first, in one short line, then the rest. |
| 6 | Cannot copy the whole chat | No "Copy chat" button. Answers have no Copy button; your own messages only show Copy on mouse-hover. A drag bug can also turn off text selection on the whole page. | Add "Copy chat", a visible Copy on every message, and fix the drag bug. |

## Changes (files)

**1. Long folder reads — Stage A (safe without Inngest)**
- `src/hooks/ask/use-ask-run.ts`: retry failed progress checks; one failed check no longer ends the run.
- `src/components/ask/AskProvider.tsx` (~line 283, 323): do not treat a failed check as "finished"; after the agent hands off, keep following the folder-read run.
- `src/lib/ask/drop/run.ts` + `src/lib/upload-limits.ts`: when running without Inngest, cap a whole-folder read (about 50 files, prefer the newest and most relevant) and cap ZIP unpack at 200 MB.
- `src/lib/ask/agent/run.ts` + `src/lib/ask/drop/run.ts`: one background run per person at a time.
- New cleanup: runs stuck in "running" for more than 30 minutes are marked failed with a clear chat line (reuse the existing EventBridge cron in `infra/cron.tf`).
- `src/lib/sharepoint/graph.ts`: add a timeout to each Microsoft request.

**1. Long folder reads — Stage B (Inngest, free Hobby plan: 50,000 steps a month)**
- Audit every scheduled job in `src/jobs/` (about 40). List each one: what it sends, to whom, and whether `infra/cron.tf` already runs it.
- Turn every scheduled job **off** by default (an env allow-list), except the Ask jobs. You approve each one before it is turned on.
- Add `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` to Secrets Manager and `infra/app.tf`; sync `/api/inngest` to Inngest Cloud.
- Needs from you: an Inngest account (free) and approval for the deploy.

**2. Lost error reason**
- `src/lib/ask/agent/run.ts` `describeDecision`: include each failed or held row's error.
- `src/lib/actions/clients/create.ts` `check()`: flag "email already has an account" before Save.

**3. Bot can invite missing staff**
- `src/lib/actions/users/invite.ts`: tier T4 → T2 (still a card; only admins can accept). Update `invite.test.ts`.
- `src/lib/actions/clients/create.ts` (line 169 and `noAccountHint`): tell the bot to prepare the invite card first, then the project card, together.

**4. Answers not carried over**
- `src/lib/actions/clients/create.ts`: describe `companyType` and `parentIndianRelationship`; keep earlier inputs when the card is prepared again.

**5. Question first**
- `src/lib/ask/agent/prompt.ts` (near lines 30–38): "If you need an answer or something blocks you, put it first in one short line. Then at most two short sentences."
- `src/lib/ask/generate.ts`: add a short `needs` field; `src/components/ask/AskAnswerCard.tsx` shows it at the top.

**6. Copy**
- `src/components/ask/AskPanel.tsx` and `AskFullPage.tsx` headers: a "Copy chat" button (plain text: "You:" / "VCFO:" lines, card titles and rows).
- `AskAnswerCard.tsx`: a Copy button on answers. `AskUserBubble.tsx`: make Copy always visible (not hover-only).
- `src/components/ask/use-ask-panel-position.ts`: restore text selection when the panel closes mid-drag.

**Docs:** fix the stale note in `docs/context/notes/ask-agent.md:91` and the `users.invite` line in `CLAUDE.md`; update `docs/context/STATE.md`.

## Order of work
1. Fixes 2, 3, 4, 5, 6 (small, independent) and Stage A — one branch, one pull request (you name it).
2. Stage B (Inngest) — a separate pull request, after you approve the job list.

## How we check it
- `npm run check` (typecheck, lint, tests) after each fix; new tests for `describeDecision`, the invite tier, the email pre-check and the retrying progress poll.
- Locally (Docker is running): seed, sign in as manager and admin, then:
  - Create-client with a missing lead → bot offers the invite card first; question shown on top.
  - Duplicate client email → card shows the problem before Save.
  - Whole-folder read with a large test folder → progress keeps going; a forced server restart ends with a clear "failed" line, not a stuck run.
  - Copy chat → paste shows every message in order.
- Production: deploy only after your approval, with an RDS snapshot first (as in `CLAUDE.md`).
