# VCFO Suite: "make it feel like mine" pass (4 Dec 2026)

## Context
The owner reviewed the live app (vcfosuite.com) screen by screen and found the same faults everywhere: duplicate navigation (sidebar repeats what the client record already has), long paragraph copy, too many buttons, dark-mode leaks, weak visuals (identical robot avatars, flat lists), and Ask VCFO that does not read images/scans on the first try. They want the whole app brought to their taste, not just the screens they captured, built unattended in the cloud, merged to main, and a notification at the end. They test; we do not run tests (typecheck only, as gate).

## Taste (write to `TASTE.md` at repo root first; every worker reads it)
```
Rules
- One place per thing. If the client record has it, the sidebar does not.
- One line, not a paragraph. Status = short phrase + icon. "! Not assigned to you", centred.
- Few buttons. One primary action per view. Secondary actions live in a menu or a tab.
- Visual over text: strips, chips, shelves, grids, avatars; numbers big, labels small.
- Compact: metric cards become one low strip; no repeated headings (name is in the top bar).
- Dark mode is first-class: no hard-coded light colours, no forced light wrappers.
- Remember where I was: last tab, last view, last place.
- Calm, professional; colour only as information; keep existing animations.
- Security-minded: never show or prefill passwords; no "new password" theatre.
Anti-patterns: "Back to VCFO Suite", explanatory banners, legal-citation copy, duplicate "Documents" buttons, sidebar groups that duplicate record tabs.
```
Skills used: `~/Desktop/claude-skills/` (taste-keeper → TASTE.md, design-rules check per screen, loop-engineer for the build: `loop/fix_plan.json` + PROGRESS/DECISIONS/LEARNINGS), plus `frontend-design`, `ui-ux-pro-max`, `ux-copy`.

## Target navigation (staff)
```
Today · Work · Requests
Clients ▸ (client fold)                ← record holds Incorporation/Registrations/Compliances/Filings/...
Compliance calendar                    ← NEW single entry: hover item → clients popover → click → that compliance in that client
Registrations                          ← list of registration types; hover → clients; click → client's registration page
Labour registers · Budgets · MIS · Receivables
Email · Docs ▸ Vault, Knowledge bank
Agent runs · Analytics · Audit
REMOVED: Incorporation group, Compliances group (Obligations/Filings), GST & MCA lookup, Payroll
```

## Work items (milestones; each item small, committed separately)

### M1 Navigation and client record
1. `src/components/shell/sidebar-items.ts`: drop `incorporationGroup`, `compliancesGroup`, GST/MCA leaves of `registrationsGroup`, `payrollItem`; add "Compliance calendar" (→ existing `/compliances/calendar`) and "Registrations" (→ `/registrations`). Keep routes alive (deep links) but unlinked. Update `shell-crumbs.ts`, `shell-back.ts`, `staff-search.ts`.
2. Sidebar auto-close: `src/components/shell/intern-sidebar.ts:21` `shellDesktopNavExpanded()` stops treating `/clients` as pinned; peek closes after navigation (`RoleSidebar.tsx:603`).
3. Hover-to-clients popover: reusable `HoverClients` (popover listing clients for an item) used in `ComplianceCalendarView` (calendar chips) and `RegistrationBoxes`/registrations list; click → record path via `internEngagementPath`/`adminProjectPath` (`src/lib/projects/project-step-path.ts`) with `?tab=compliances&item=<id>` / `?tab=registrations&item=<stepId>`. Data: existing `useRegister` (`/api/filings`) and `registrationRows()`.
4. Record tabs (`src/views/client-record/RecordTabs.tsx`): rename Obligations → Compliances; add Filings tab (reuse `StaffClientFilings`); add Settings tab holding SharePoint link + CC (moved from header); remember last tab per user in localStorage (fallback when no `?tab=`).
5. Record header (`InternEngagementOverview.tsx`, `ProjectDetail.tsx`, `RecordHeadParts.tsx`): remove big duplicate name block, "Documents N" button and Download/SharePoint/CC from header; keep a compact identity line (avatar, name, stage chip, "Step 4/14 · With SBC") styled better; Download moves into the Documents tab.
6. Registrations tab: metric cards → one low strip (`FilterStrip`, `spectrum-parts.tsx:195`); hide the inner "Registrations" head + "All my clients" inside a record (`RegistrationsView.tsx:270`, force scope to the record).
7. Documents tab = Vault UI: render the Vault explorer (`DocumentVaultPage` parts: `vault-tree.ts`, `document-vault/*`) scoped to the client instead of `RecordDocuments` flat list.
8. Team tab: list admin beside manager (`src/db/repositories/client-portal.ts:148-181`, role "Admin").
9. Dark mode: receivables hard-coded light colours (`TemplatesTab.tsx`, `ComposeSummary.tsx`, `EmailLogTab.tsx`, `ReceivedEmailDialog.tsx`, `InvoicesInEmail.tsx`) → tokens; sweep `bg-white|#fff|text-black|bg-[#` in `src/views` + `src/components`.

### M2 Remove Payroll and lookups
10. Delete payroll: routes `app/app/*/payroll`, `src/views/payroll/*`, `src/lib/payroll/*`, client-portal sidebar/routes entries, Ask `listZohoPayroll` tool, e2e spec. (No DB tables exist.)
11. Remove GST & MCA lookup pages from nav; move lookup into project creation: in `CreateProjectPhasePath` "Post-incorporation / already incorporated" path add GSTIN (prefill via existing `/api/tools/gst-lookup`) and CIN field (prefill only if the existing MCA provider supports CIN, else manual); manual entry always allowed. DIN lookup stays reachable from the director form, not the sidebar.

### M3 Copy: short, one line, everywhere
12. Copy table (`docs/copy/COPY-CHANGES.md`): every user-facing string > 80 chars in `src/views` + `src/components` (≈140) rewritten to one line; empty states become centred "! <short line>" via `src/components/ui/empty-state.tsx` (add `tone="notice"` with ! icon). Examples:
    | Where | Now | New |
    |---|---|---|
    | MIS empty `MisManager.tsx:82` | No MIS is assigned to you. Ask the manager to add you as an editor. | ! Not assigned to you |
    | Receivables `app/receivables/manager/page.tsx:31` | No receivables sheet is assigned to you … Back to VCFO Suite | ! Not assigned to you (no back link; inside the shell like MIS) |
    | Labour banner `LabourRegistersPage.tsx:225` | Both stacks apply this month. This state has not notified… | Old and new rules both apply this month |
    | Compliance not started banner | Tiro Consulting LLP isn't incorporated yet. Its compliance calendar… | Starts after incorporation |
    | Agents today, Waiting on client etc. | multi-sentence | one line |
13. Receivables manager renders inside the staff shell (layout) like MIS; remove "Back to VCFO Suite".

### M4 Visual upgrades
14. Today: remove "Agents today" (`src/views/agents/AgentsToday.tsx` usage on Today).
15. Agent avatars: design one distinct SVG face per card agent (different head shapes, eyes, antennae; not colour swaps) in `src/components/card-agent/avatars/`; map by agent id (`src/lib/card-agents/card-agents.ts`). Registration box (`RegistrationBoxes.tsx` `BoxTile`) becomes a banner card: heading/meta on the left, large agent avatar on the right (like the owner's banner reference).
16. Knowledge bank: real bookshelf — book spines (title vertical, varied height/colour per category) on wooden shelves, click to open (`KnowledgeBankPageSections.tsx` `FolderShelf`); upload form moves into a dialog behind one "Upload" button.
17. Upload rows: shared `UploadTile` (large rectangular drop box, icon, name, status) in a grid; use in labour `UploadCard.tsx` and step file fields (`milestone-form/editable-field.tsx:340`).
18. Labour registers simplify: state page = map + list + one-line status; remove the cache-key/code block and paragraph rails; period page = one strip of counts + upload grid + one "Build registers" action; merge "Where each state has got to"/"What we have checked" into one tab.

### M5 Settings and security
19. `src/views/settings/AccountSettings.tsx` + `account/settings-layout.tsx`: single column with left section nav, label above input (fixes one-letter wrap), design-system cards. Password: hide behind "Change password" (current + new + confirm in a dialog, strength meter, never prefilled, autocomplete="new-password"/"current-password"); remove always-visible new-password block.

### M6 Ask VCFO reading (first attempt)
20. `readClientFile` (`src/lib/ask/tools/connectors/sharepoint.ts:239,444`) reads images and scanned PDFs through the upload reader (`src/lib/ask/data-router/read.ts` `readFile`); reports skipped pages.
21. Image normalise (resize ≤1568px, rotate, <5 MB, HEIC) before sending (`read.ts:505`).
22. Scan detection by text density + per-group try/catch (`pdf-pages.ts:51`, `read.ts:537`).
23. Visual reads use Sonnet tier, higher token cap, one retry on broken JSON (`read.ts:166`, `config.ts:63`).
24. Full identity values for write actions server-side (`masked-provider.ts:68`, `mask.ts:174`), last-4 in chat only; don't cache empty SharePoint reads (`drop/run.ts:235`).
25. Deploy the pending local commits (short fill summary 188165e5, dark Team tab d39887c7) are included since the work branches from the current worktree HEAD.

## Execution (cloud, unattended)
- Branch `ui/owner-taste` from `/home/farhath/Documents/vcfo-ask-invite-user` HEAD (includes today's unmerged commits); push to origin.
- Run as loop-engineer: `loop/fix_plan.json` with items 1–25, `done_means` per item; gate = `npx tsc --noEmit` + `npm run lint` (owner: no tests). One remote cloud agent per milestone (Agent `isolation: "remote"`), sequential where files overlap (M1 before M3/M4).
- After all milestones: one PR into main titled **"Owner taste pass"** (owner chose), squash-merge, push main, then deploy (docker build → ECR `:sha` + `:latest` → App Runner; rollback image = current live `vcfo-suite:5e386a80`), then PushNotification to the owner with the summary + rollback tag.
- No DB migrations expected (payroll has no tables). No RDS changes.

## Verification
- Gate per item: typecheck + lint clean.
- End: grep checks (no `Payroll` in nav/routes, no `Back to VCFO Suite`, no `data-theme="light"` wrappers, no copy string > 100 chars in views), and design-rules checklist per changed screen in the PR description. Owner tests in the browser.
