# Building turn · MIS

You are in building mode. Do one item and stop.

Spec: `docs/specs/mis/PLAN.md` and `docs/specs/mis/WIREFRAMES.md` (frozen; never edit them)
Gate: `npm run typecheck && npx eslint <touched files> && npx vitest run <touched tests>`; at a milestone end, `npm run check`
Loop folder: `docs/specs/mis/loop/`

1. Read `fix_plan.md`, `PROGRESS.md` and `DECISIONS.md` in the loop folder, and `CLAUDE.md`.
2. Run the gate. If it is red, this turn's only job is to make it green.
3. Take the first open item in `fix_plan.md`. Take only one.
4. If the item ends a milestone and the milestone is not marked "reviewed", stop and say so.
5. Search the code for something to reuse before you write anything new.
6. Write or extend the test the item names. Run it and see it fail.
7. Build the smallest change that makes it pass. Stay inside what the spec asks.
8. Run the gate.
   - Green: stage only the files you changed, commit with a message that names the item,
     tick the item, and add one line to `PROGRESS.md`.
   - Red after two tries: revert your changes, write what failed under the item, and stop.
9. If you made a major choice that the spec did not make, add a row to `DECISIONS.md`.
10. Stop. Do not start another item.

Never in a turn: deploy, migrate a shared database, push to the main branch, delete files
you did not create, commit client data, or use a secret that is not already in the local environment file.
