# Taste (VCFO Suite owner)

You want: a calm, professional tool that does the work for the user. Because: the users are accountants and CA staff who want answers and finished work, not options. So I will: show plans and results as compact tables and step lists, colour only as information, one primary action per card.

## Rules
- Calm professional look. Neutral hairlines, no decorative colour lines or gradients. Colour only as information (status).
- No duplicate navigation: no page titles or pickers that repeat the sidebar; few compact dropdowns instead of long chip rows.
- Each client keeps its own identity colour on lead screens.
- Keep the owner's animations and popups; restyle, never remove.
- In chat: tables, step lists and short lines. No long paragraphs.
- The assistant does not refuse or bounce the user; it does the work or shows the plan to do it.
- One primary action per card (Run plan, Accept all, Connect).

## Anti-patterns
- "I can't do that from chat yet." style dead ends.
- Asking "Which client?" when the user said "all".
- Indigo gradients, cards inside cards, emoji icons.

## Proposed
- (2026-12-01) PlanCard modelled on Claude Code plan mode: goal line, numbered steps with read/write tag, Run / Edit / Cancel.
- (2026-12-01) Connections modelled on Linear Settings → Integrations: one row per connector, status chip, single Connect/Reconnect button.
