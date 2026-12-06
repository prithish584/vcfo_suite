---
name: taste-keeper
description: Learns, stores and applies the user's taste and way of thinking, not just their steps. Keeps a TASTE.md file, says the taste back before building, and turns every correction into a lasting rule. Use before any design, UI, copy or product decision; when starting work in a new project; when the user explains how they think; and whenever the user says "not what I meant", "not like this", "this looks AI made", "too much", "understand my taste", "learn my style" or "remember this". Use it even if the user does not mention taste, when output risks looking generic.
---

# Taste keeper

Steps say WHAT to do. Taste says WHY, and how it should FEEL. Without the why, Claude follows the steps
and still produces something generic. This skill captures the why and keeps it.

```
 read TASTE.md ─▶ mirror back ─▶ build ─▶ check vs taste ─▶ show
       ▲                                                     │
       └──── user corrects ─▶ Proposed rule ─▶ confirmed ◀───┘
```

## Files
- `./TASTE.md` in the project: project taste. Wins when the two disagree.
- `~/.claude/TASTE.md`: personal taste for every project. With a second Claude account, keep one file
  and link it: `ln -s ~/.claude/TASTE.md ~/.claude-account2/TASTE.md`.
- If the project has a `ui-ux-pro-max` design system (`design-system/*/MASTER.md`), TASTE.md sits beside
  it: MASTER.md holds tokens, TASTE.md holds the reasons and feelings.
- New file: copy `templates/TASTE.md`.

Read both files before work. Update them after work. Taste that is not written down is lost next chat.

## Learn taste (file empty or thin)
Show, then ask. Open questions like "what style do you like?" get vague answers.

1. Show 2 or 3 small ASCII sketches or named real apps side by side. Ask "Which feels more like you, and why?"
   Ask one question at a time, with multiple-choice answers.
2. Ask for 3 apps or sites they love and 1 they hate, with one line of WHY each.
3. Ask how they decide: from the end user's task? from data? from looks? from speed?
4. Write it into TASTE.md in the user's own words. Do not polish it into generic words like "clean" or
   "modern", because generic words carry no information.

Pair each rule with a do/don't example. Examples set the shape; short rules keep it stable across a long chat.

## Mirror back (before building)
Say in 3 short lines, then wait for "yes":
```
You want: <feeling>.  Because: <their reason>.  So I will: <concrete choice>.
```
If the user corrects the mirror, update TASTE.md first, then continue.

## Learn from corrections
Signals: "no", "not like this", "looks AI", "too much", "I meant…", "remember…", or the user redoing
your work by hand.

1. Find the rule behind the correction. Write it as one line plus why.
2. Add it under `Proposed` with the date.
3. Apply it to the current work now.
4. Move it to `Rules` when the user confirms it, or when the same correction happens a second time.
   Waiting stops one-off moods from becoming permanent rules.

## Named looks
If TASTE.md names a look (minimal, brutalist, editorial…), use the matching preset skill
(`taste-minimalist`, `taste-brutalist`, `frontend-design-taste`) for the visual system. Use one style
system per project. TASTE.md still decides the reasons.

## Check before showing
- Put the work side by side with the references from `research-first`.
- Check every line in `Rules` and `Anti-patterns`. Fix any fail before the user sees it.
- Run the `design-rules` skill for UI.

## Good vs bad taste lines
```
BAD   modern, clean, nice                  → says nothing
GOOD  one main action per screen, like Linear; I hate choosing between 5 buttons
BAD   user friendly
GOOD  my users are accountants, not techy; every label is a word they use in Tally
```
