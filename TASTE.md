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

## Confirmed 4 Dec 2026 (owner review of the live app)
- One place per thing. If the client record has it, the sidebar does not.
- One line, not a paragraph. A status is a short phrase with an icon, for example a centred "! Not assigned to you".
- Few buttons. One primary action per view; secondary actions live in a menu or a tab.
- Visual over text: strips, chips, shelves, grids and avatars; numbers big, labels small.
- Compact: metric cards become one low strip; no repeated headings (the name is already in the top bar).
- Dark mode is first-class: no hard-coded light colours and no forced light wrappers.
- Remember where the person was: last tab, last view, last place.
- Calm and professional; colour only as information; keep existing animations.
- Security-minded: never show or prefill passwords.
- Avatars are characters: each agent has its own face and shape, not the same robot in another colour.

## More anti-patterns (4 Dec 2026)
- "Back to VCFO Suite" links, explanatory banners, legal-citation copy.
- Duplicate "Documents" buttons; sidebar groups that repeat record tabs.
- Long helper sentences under every field or card.

## Confirmed 11 Dec 2026 (owner review of the live app)
- No page title and no meta line ("5 open · 1 company") at the top: the top bar already names the page. View switches, period arrows and buttons share the tabs row or the filter row; a lone button sits in its list card's head.
- The period goes beside the list title in words: "November – December 2026 · FY 26-27".
- Warnings are a small yellow triangle beside the thing they are about; the message shows on hover. No warning cards or banners.
- One back button, in the top bar beside the SBC logo. None inside pages.
- No duplicate actions: no "Open" button when the whole row opens; no in-record strip that repeats the top bar.
- Section titles are one or two words ("Clients", "Capacity"), never "· where each one is" tails.
- Grouped lists open with every group closed.
- A page with several groups gets underline tabs, like the client record (People: Managers, Admins, Project leads, Clients, Projects).
- Data taken from a government portal carries a small ↗ "Official portal" link to that portal.
- Before a client is incorporated, show what is planned (the filings it will owe, greyed), never an empty page.
