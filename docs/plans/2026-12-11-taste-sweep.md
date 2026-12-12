# Taste sweep plan, 11 Dec 2026 (hand-off to the "Dashboard cleanup" chat)

Owner: Farhath. Written by another Claude session that read the whole "Dashboard cleanup" chat
(session 67e50a68), the owner's 20 screenshots, the Desktop skills (taste-keeper, design-rules)
and the code. The owner said: **build everything in this plan. From now on, the owner talks only
to the Dashboard cleanup chat.**

## 0. Before you start (state of the tree)

- The work of the Dashboard cleanup chat is **still uncommitted**: about 132 changed files in
  `~/Documents/vcfo-suite`. The checked-out branch is now `feature/cin-autofill`, not
  `chore/remove-record-strip`. Check `git status` and `git branch` first. Make sure the cleanup
  work goes to the right branch before you build more on top of it.
- The project rule says: ask the owner for the PR title before you open a PR. That question is
  still open from the earlier chat.
- Read `TASTE.md` (project) and `~/.claude/TASTE.md` (personal, new today) before you build.
- Use the Desktop skills on every step: taste-keeper (check every rule), design-rules (screenshots
  at desktop and phone width before you show anything), loop-engineer for the multi-step build.
- Write tests first. Keep typecheck, lint and the full test suite green.
- Keep the live progress tracker (VCFO Review Tracker artifact) up to date with these P items.
- Talk to the owner in ASD-STE100 simple English, bordered tables about 50 characters wide, and
  ASCII diagrams.

## 1. The owner's taste (why, not steps)

| Owner said | The rule behind it |
|---|---|
| remove this entire strip | The top bar names the page. Do not repeat it inside. |
| just Clients is enough | Titles are 1 or 2 words. No explaining tails. |
| remove phase progress, redundant | Merge a card into a table column. One view per fact. |
| back arrow beside the logo, every page | One fix becomes a rule for all pages. |
| move Monthly, Export down to the tabs | The top of the page is for data, not for controls. |
| red checkbox, not Overdue | A sign is better than a word. |
| yellow triangle, hover to read | Details on demand. No bulky boxes. |
| keep them all closed | Overview first. Details on click. |
| remove the Open button | If the row opens, a button is a duplicate. |
| why is this page empty? | Never show an empty page. Show the plan, greyed. |
| links to official portals | Show the source. Users must trust the data. |
| Before/After: prototype or production? | Demo leftovers break trust. Production grade only. |
| tabs everywhere, merge People and Managers | Group with tabs. One place per thing. |
| (12 Dec) Agents group: sidebar | Exception to "tabs everywhere": the staff Agents pages stay as a sidebar group (PR #129). |
| explain in ASCII first, then build | Agree on the picture before the code. |
| is the PR merged? show progress always | Make status visible. Do not make the owner ask. |

How the owner reviews:
```
 live site --> screenshot --> "this is useless"
     ^                              |
     |                              v
  "is it        apply to <-- delete / move /
   deployed?"   every page      merge
     ^              |
     +--- proof <---+
```

## 2. What to build (all of it)

Code locations come from a grep of the working tree on 11 Dec. Check each one again before you edit.

| ID | Change | Rule | Where to start |
|---|---|---|---|
| P01 | Staff Incorporation sidebar group (Overview, Part A, Part B, Board resolutions, Documents) becomes 1 item; the page gets underline tabs. | Tabs, one place | `src/components/shell/sidebar-items.ts:91-99` |
| P02 | Remove the Updates group (Announcements, Notifications, Official updates) from the sidebar and the megaphone from the top bar. The bell opens a panel with tabs Notifications, Announcements, Official. | No duplicate | `sidebar-items.ts:147-161`, top bar |
| P03 | Docs group (Vault, Knowledge bank) becomes 1 Documents item with tabs. | Tabs | `sidebar-items.ts:123-128` |
| P04 | Manager sidebar: remove Project leads (`/team`). People has that tab now. | No duplicate | `sidebar-items.ts:336` |
| P05 | Ask VCFO is in 3 places (sidebar icon, corner pill, robot). Keep the robot + "Ask VCFO" launcher in the corner only. Remove the sidebar icon. Add bottom space to lists so the robot never covers rows. The robot hides while the user scrolls. Keep its animation. | One place | shell, Ask VCFO launcher |
| P06 | Super admin: Firm log and Client log become 1 Audit item with 2 tabs. | Tabs | `sidebar-items.ts:306-308` |
| P07 | Remove big visible titles still on record pages: EngagementDetail, ObligationView, RegistrationView, LeadPage, DocPackView, MeetingPage, SuperProjectDetail, EngagementStepDetail, detail-parts, MisHeader ("Monthly MIS Dashboard"). Keep an sr-only h1. Keep the one meta line (Manager . Lead). Print views and shared public views may keep their title. | Top bar names it | `src/views/**` (grep `<h1 className="` without sr-only) |
| P08 | Labour registers home: the hero ("LABOUR REGISTERS . NOVEMBER 2026 / Pick a state to open its registers / Pick a state.") and the 4 stat boxes become 1 low strip: "4 states . 20 forms . 5 due in Kerala . 3 yr" with "Rules and checks" on the right. | Space for data | `src/views/labour-registers/LabourRegistersPage.tsx` |
| P09 | Labour batch page: remove "batch 78ef0593" (raw id) and the sentence "Nothing is generated until the inputs are marked ready." Show 1 line: "Nov 2026 . Inputs 0 of 5 . Registers 0". The Build button is disabled with a hover hint. | Production | `src/views/labour-registers/BatchPage.tsx` |
| P10 | Replace the yellow warning boxes (about 90 files use `bg-warning*` / `border-warning` / Banner / Callout) with the yellow triangle + hover text beside the thing it is about. Reuse `WarnNote` from labour registers; move it to a shared place. | Hover, not box | grep `bg-warning-soft|border-warning|Banner|Callout` |
| P11 | Helper lines such as "Drag anywhere to move the map . scroll or pinch to zoom . click a card for details" go into a small ? icon with hover. | Less text | journey map, other helper lines |
| P12 | Empty states become 1 short line ("Nothing due", "No filings"). No second explaining sentence. | Less text | `EmptyState` callers |
| P13 | Map credit paragraph on Labour registers ("Map geometry: svg-maps/India by Victor Cazanave, CC BY 4.0...") goes into an (i) icon with hover. Keep the credit reachable: the CC BY licence needs it. | Less text | LabourRegistersPage |
| P14 | Colour legends under tables ("Done, Current phase, Stuck, Not started, SBC step...") go into an (i) hover on the column head. | On demand | Clients table, Phase legend |
| P15 | Remove the remaining Open buttons/links where the whole row opens: `SuperRisks.tsx:171`, `SuperAttentionPanel.tsx:95`, `DashboardSecondaryRow.tsx:111`, `LeadOverdueFilings.tsx:83`, `ObligationsPage.tsx:424` (client), `LeadExpandList.tsx:60` column. Make the row the link. Keep chips that only say the status "Open". | No duplicate | listed files |
| P16 | People rows (Managers tab): the "Reports to" dropdown and "Assign project" button move into the row menu (⋮). The row shows the name, "> Krishna" as text, the project chips, the risk count and ⋮. | Few buttons | FirmPeople / ManagersPage |
| P17 | Replace the 5 `window.confirm` popups with app dialogs or an Undo toast: `RequestListsPage.tsx:278`, `PartnerLogin.tsx:35`, `TeamPane.tsx:128`, `Hedges.tsx:165`, `TemplatesTab.tsx:83`. | Production | listed files |
| P18 | Journey map toolbar (Move map, Arrange cards, +, -, Fit, Reset layout) becomes 1 small icon group inside the map, bottom right. | Few buttons | journey map |
| P19 | Hide zero badges ("Documents 0", "Notes 0"). A number strip where every number is 0 is hidden. A card with only zeros ("This month 0 0 0 0") becomes 1 line: "This month: nothing yet". | Less noise | record tabs, KPI strips |
| P20 | Hide the pager line ("1-5 of 5", "0 rows . page 1 of 1") when all rows fit on 1 page. | Less noise | shared grid/table |
| P21 | Filings: when only 1 client is in view, show 1 row per filing with the status checkbox. Remove "1 of 1 filed" and its bar. | No duplicate | Filings grouped list |
| P22 | Demo and test data on the live site ("Bonterra Demo", to-do "HI", "Client question: Change 123"). Add a demo flag; live lists and counts leave flagged records out. Do not delete data without asking the owner. | Production | data layer |
| P23 | Official portal ↗ links on the client record: GSTIN (GST portal search), CIN (MCA), director DIN (MCA), PAN (Income tax). Hover text "Official portal". | Source | client record details |
| P24 | Planned state for other empty tabs before incorporation (Directors, Documents, Registrations): show what will come, greyed, as done for Compliances. | Never empty | client record tabs |
| P25 | Project/client chips use each client's own identity colour (already a TASTE rule), short name, full name on hover. Not all yellow. | Identity | People rows, chips |
| P26 | One status sign everywhere: checkbox grey = not due, amber = due soon, red = overdue, green tick = done. Use it in My day, Filings, Obligations, client steps, Work to-dos. | Sign over word | status chips |
| P27 | Remember per person: filters, period (Monthly/Quarterly/Annual), open groups, map zoom. | Remember place | localStorage / user prefs |
| P28 | Add a "taste test" to CI that fails on: a visible big h1 on an app page, an "Open" button inside a clickable row, `window.confirm`, yellow warning box classes, dashed borders (that test already exists; extend it). | Rule for all | tests |
| P29 | Show the build version and deploy date at the bottom of the account menu. | Visible status | account menu |

Suggested order: P07, P10, P15, P19, P20, P28 first (same pattern as approved fixes, low risk),
then navigation P01-P06, then the rest.

## 3. Diagrams (before / after)

```
P01 Staff Incorporation
 BEFORE (sidebar)        AFTER (sidebar + page)
 Incorporation  v        Incorporation
   Overview              ------------------------
   SPICe+ Part A         Overview | Part A |
   SPICe+ Part B         Part B | Resolutions |
   Board resolutions     Documents  (page tabs)
   Documents

P02 Updates
 TOP BAR BEFORE: [search] [megaphone] [bell 13]
 TOP BAR AFTER : [search] [bell 13]
 SIDEBAR BEFORE: Updates v / Announcements /
                 Notifications 13 / Official
 SIDEBAR AFTER : (gone)
 CLICK THE BELL:
 +--------------------------------------------+
 | Notifications 13 | Announcements | Official|
 |--------------------------------------------|
 | o GSTR-1 filed . WebPT          2 min ago  |
 | o Name approved . Emburse       1 h ago    |
 +--------------------------------------------+

P03 Docs                 P04 Manager sidebar
 BEFORE     AFTER         BEFORE         AFTER
 Docs v     Documents     People         People
  Vault     ----------    Project leads  (tab now)
  Knowl.    Vault |
  bank      Knowledge bank

P05 Ask VCFO
 BEFORE: 3 places
 sidebar [*]   corner (Ask VCFO)   robot [o_o]
 | Satish Kumar         [Assign]  [:] |
 | Acumatica India Pvt   [o_o] <- covers row
 AFTER: 1 place
 | Satish Kumar                   [:] |
 | Acumatica India Pvt Ltd        [:] |
 | (empty space at the end of list)   |
                       [o_o] Ask VCFO
 the robot hides while you scroll

P06 Super admin audit
 BEFORE        AFTER
 Firm log      Audit
 Client log    --------------
               Firm | Client

P07 Record pages
 BEFORE
 top: Projects / Acumatica India Private Limited
 | Acumatica India Private Limited  (28px)    |
 | Manager Satish Kumar . Lead Nizam          |
 | Incorporation | Registrations | Filings    |
 AFTER
 top: Projects / Acumatica India Private Limited
 | Manager Satish Kumar . Lead Nizam     [:]  |
 | Incorporation | Registrations | Filings    |

P08 Labour registers home
 BEFORE
 LABOUR REGISTERS . NOVEMBER 2026
 Pick a state to open its registers  [Rules]
 Pick a state.     [4]  [20]  [5]  [3 yr]
 AFTER
 4 states . 20 forms . 5 due in Kerala . 3 yr
                           [Rules and checks]
 | map |  Haryana  Karnataka  Kerala  ...  |

P09 Labour batch page
 BEFORE
 < Labour registers / Haryana   batch 78ef0593
 Period    | Inputs ready | Generated | Regs
 Nov 2026  | Not yet      | -         | 0
 Nothing is generated until the inputs are
 marked ready.               [Build registers]
 AFTER
 Nov 2026 . Inputs 0 of 5 . Registers 0
                       [Build registers] grey
         hover: "Mark the inputs ready first"

P10 Warnings (example)
 BEFORE
 +--------------------------------------------+
 | ! This director has no DIN. Add the DIN    |
 |   before you file DIR-3 KYC.               |
 +--------------------------------------------+
 AFTER
 Ravi Kumar   Director  /!\
              hover: "No DIN. Add it first."

P11 + P18 Journey map
 BEFORE
 Drag anywhere to move the map . scroll or
 pinch to zoom . click a card for details
 [Move map][Arrange][+][-][Fit][Reset layout]
 |                 journey map                |
 AFTER
 +-------------------------------------- [?] -+
 |                 journey map                |
 |                          [+][-][fit][reset]|
 +--------------------------------------------+

P12 Empty states
 BEFORE
 | Due in the next 15 days               0 |
 | Nothing due in the next 15 days.        |
 | Filings appear here 15 days before      |
 | their due date.                         |
 AFTER
 | Due in 15 days               Nothing due|

P13 Map credit
 BEFORE
 Map geometry: svg-maps/India by Victor
 Cazanave, CC BY 4.0. Modified: the two Daman
 and Diu shapes are served as one union ...
 AFTER
 | map |                                  (i)
        hover (i): "Map: svg-maps/India, CC BY 4.0"

P14 + P20 Legends and page counter
 BEFORE
 | WebPT    Name Approval   73%  In progress |
 | 1-5 of 5                                  |
 | # Done # Current # Stuck # Not started    |
 | # SBC step # Waiting on client # MCA      |
 AFTER
 | CLIENT   NOW AT   PROGRESS (i)   HEALTH   |
 | WebPT    Name Approval   73%  In progress |
   hover (i): # Done # Current # Stuck ...
   page counter shows only when rows > 1 page

P15 Open links
 BEFORE | Form MGT-7  WebPT  Overdue  [Open] |
 AFTER  | Form MGT-7  WebPT  Overdue      >  |
        (click anywhere on the row)

P16 People rows
 BEFORE
 AA Afreen Afroze  [Reports to v][Assign][:]
    afreen@sbcllp.in . 1 project . 1 at risk
    [Emburse India Private Limit...]
 AFTER
 AA Afreen Afroze   > Krishna  [Emburse]  [:]
    afreen@sbcllp.in . 1 at risk
                [:] Reports to
                    Assign project
                    Reset password
                    Delete

P17 Confirm popups
 BEFORE (grey browser popup)
 +- vcfosuite.com says --------------------+
 | Cancel this list? Reminders stop.      |
 |                         [Cancel] [OK]  |
 +----------------------------------------+
 AFTER (in the app, bottom of screen)
 List cancelled. Reminders stopped.  [Undo]

P19 Zeros
 BEFORE
 Incorporation 1/14 | Regs 23 | Docs 0 | Notes 0
 [0 Overdue][0 Due 15d][0 Waiting][0 Filed]
 This month  0 Data  0 Prepared  0 Filed  0 Ack
 AFTER
 Incorporation 1/14 | Regs 23 | Docs | Notes
 (the number strip hides while all are 0)
 This month: nothing yet

P21 Filings with 1 client
 BEFORE
 29 NOV  Form MGT-7     [MCA] 0 of 1 filed == v
         WebPT India ...  Saigowtham  Overdue
 AFTER
 [x] 29 NOV  Form MGT-7  [MCA]  Saigowtham  >
  red box = overdue. 1 row, no group.

P22 Demo data on the live site
 BEFORE
 Client accounts          To-do
   Acumatica India          [v] HI      <- test
   Bonterra Demo  <- test   Change 123  <- test
 AFTER
 Demo clients carry a "demo" flag. The live
 site leaves them out of lists and counts.

P23 Portal links on the client record
 GSTIN  29ABCDE1234F1Z5       [->] GST portal
 CIN    U72900KA2022PTC...    [->] MCA
 PAN    ABCDE1234F            [->] Income tax
 DIN    09123456 (director)   [->] MCA

P24 Planned state (Directors tab, before COI)
 BEFORE |            No directors yet            |
 AFTER  | [ ] Ravi Kumar    DIN after SPICe+     |
        | [ ] Asha Rao      DIN after SPICe+     |
          grey rows, from the Client Details step

P25 Client chips
 BEFORE  [Emburse India Private Limit...]  all
         [Tiro Consulting LLP]             yellow
 AFTER   [EI Emburse] [TC Tiro] [AI Acumatica]
         own colour each; full name on hover

P26 One status sign
 [ ] grey    not due yet
 [!] amber   due today or soon
 [x] red     overdue
 [v] green   done
 Used in: My day, Filings, Obligations,
 client steps, Work to-dos

P27 Remember the view
 leave Filings:  Quarterly . Q3 . GST . 2 open
                         |
 come back next day -----+--> same view

P28 Taste test in CI
 git push --> CI --> taste test
   big title on an app page         fail
   "Open" button inside a row       fail
   grey browser "OK?" popup         fail
   yellow warning box               fail
   dashed border                    fail (exists)

P29 Build date
 [KT] menu
   Krishna Tungam
   Settings
   Sign out
   -----------------------------------
   v2026.12.11 . deployed 11 Dec 02:30
```

## 4. Done means

- Every P item built, with tests, on the correct branch.
- Typecheck, lint and the full test suite pass.
- design-rules check with screenshots at desktop and phone width.
- TASTE.md updated with any new rule the owner confirms.
- Tracker updated. Owner told: built, tested, committed, PR, merged, deployed (each yes or no).
- Ask the owner for the PR title before the PR. Do not deploy without the owner.
