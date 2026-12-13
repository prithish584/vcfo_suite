# One app for everyone (Zoho-style access)

Status: being built, Dec 2026. Plan approved by Farhath on Dec 13 2026.
Builds on PLAN.md (access boxes, PR #126).

## The idea

Everyone uses the same pages, the same menu and the same Home. The super admin sees everything.
Every other person sees only what their access role (and their own extras) allows. This is how
Zoho CRM and Zoho Books work: one app, profiles decide what each person can see and do.

## Four locks

| Lock   | Question it answers               | Where it lives                         |
|--------|-----------------------------------|----------------------------------------|
| Module | Can this person open this area?   | `src/lib/access/catalog.ts` view keys  |
| Action | Can they edit, approve, delete?   | `<module>.<action>` keys               |
| Scope  | Whose records: mine, team, all?   | hierarchy (lead scope, #141)           |
| Field  | Which fields can they see?        | field locks in the catalog (P2)        |

## Owner powers (P1)

The super admin is the firm's owner. These powers are not boxes in the access grid, so nobody can
be given them. The list is `OWNER_POWERS` in `src/lib/access/owner.ts`; the check is `isOwner`.

- Make another super admin, or step down. The firm always keeps at least one super admin.
- Delete a firm admin's account. (Since 13 Dec 2026 the owner lets every firm admin create a firm
  admin, make a staff person an admin or move an admin back, in People; see `mayManageAdmins`.)
- Change the Admin role, and a firm admin's own boxes.
- Developer console.
- Later, when built: firm security rules, delete the firm or export all data, billing.

Screens: Firm settings > Roles > Owner powers (super admin only).
API: `GET/POST /api/access/owner`.

Day-one rule: nobody loses access they have. The only change is that a firm admin can no longer
create or remove another firm admin, or change the Admin role.

## Firm overview modules and field locks (P2)

Four new modules in a new group, Firm overview. They were the super admin's own pages. Nobody
holds them by default, so day one is unchanged. The super admin can tick them for a firm admin;
managers and leads can never hold them (`adminHolds` in `src/lib/access/effective.ts`).

| Module        | Key(s)                       | Data it opens                                  |
|---------------|------------------------------|------------------------------------------------|
| firm_health   | `firm_health.view`           | `/api/super/overview`, `/api/super/insights`   |
| risks         | `risks.view`                 | the Risks page (needs firm health)             |
| growth        | `growth.view`, `growth.edit` | `/api/super/growth/*` (pipeline, demo requests)|
| firm_reports  | `firm_reports.view`          | the partner report page (needs firm health)    |

Saved and scheduled partner reports stay with the super admin for now, because a scheduled
email runs as its owner. The Team overview page stays under People.

Until P4 the pages still open only under the super admin's menu; the data already follows the
boxes.

Field locks (`src/lib/access/fields.ts`, `FIELD_LOCKS`): the server removes a locked field before
it answers. Client profitability (`mis_profitability.view`) is now removed on the server from the
MIS month and from published versions; before, only the screen hid it. The salary split
(`mis_salaries.view`) was already removed on the server.

## One set of web addresses (P3, was P4 in the plan)

Built before the one menu, because the menu links to these addresses.

Every page has a short address, `/app/<page>`, that works for every role. The proxy sends it to
the same page in the person's own workspace: `/app/mis` is `/app/lead/mis` for a project lead and
`/app/admin/mis` for a firm admin. A few words differ by workspace and are mapped
(`home`/`today`/`dashboard`, `work`/`tasks`, `clients`/`projects`, `documents`/`vault`). The role
addresses keep working, so no bookmark or email link breaks. The list of pages is
`APP_PAGES` in `src/lib/access/app-pages.ts`; a test keeps it equal to the `app` folder.

Moving the 207 page files into one folder was not needed for this, and stays a later clean-up.

## Build order

| Step | What                                                                 |
|------|----------------------------------------------------------------------|
| P1   | Owner powers                                                         |
| P2   | Catalog: four new modules (firm health, risks, growth, team), field locks |
| P3   | One menu built from the catalog                                      |
| P4   | One URL tree `/app/<page>`, old URLs redirect                        |
| P5   | One Home made of cards; default layout per access role               |
| P6   | Client portal on the same cards, with a Client access role          |
| P7   | Personal Home layout; retire the old role homes                      |

## P4: one menu

Every staff person (super admin, admin, manager, project lead) now gets one menu, in one order,
with the same names (`STAFF_MENU` in `src/components/shell/sidebar-items.ts`).

- Each row names a short address (`/app/mis`). The menu shows it at the person's own workspace
  address (`/app/lead/mis`), with `shortAppPathTarget`. A row whose page is not in that workspace
  is left out.
- The access boxes then remove the modules a person cannot open (`filterNavByAccess`). A row can
  name its own module: the Team load view follows Firm health, so admins and managers do not get a
  Team row until the owner ticks that box.
- The same page has the same name everywhere: "Today" (was "Overview" for the owner) and
  "Clients" (was "Projects" for admins and managers).
- Only the super admin gets the owner rows: Firm, Portal and Developer console.
- Clients and developers keep their own menus.

Day one: every row a person had is still there. Admins now also see Receivables, and the owner
also sees Approvals, Receivables, Analytics and Ask VCFO sources, because those pages are already
open to them.

## P5: one Home

The Home page is one board of cards (`src/lib/home/widgets.ts`, `src/views/home/HomeBoard.tsx`).

- Every staff person chooses from the same cards. Each card belongs to one access module, and a
  person sees it only when they hold that module.
- Each role starts with a default layout that is close to its old Home.
- Each card loads its own data, so the board has no page-level read to fail.
- The old Homes stay and are the default. A "Try the new Home" button turns the board on in this
  browser, and "Back to the old Home" turns it off (`HomeSwitch`). `?home=board` sets it from a
  link. Day one is unchanged.

## P6: the client portal on the same cards

Clients get one access role, the Client role (`src/lib/access/client-portal.ts`).

- It is a system row in `access_roles` with `system_key` = `client`, so no table changes.
- Its boxes are the client Home cards (`portal.<card>`). Firm settings › Roles › "Client role" ticks
  them. The client Home draws a card only when its box is ticked.
- Day one: there is no row, and no row means every card is on. While the role loads, or if the read
  fails, every card is on.
- The role only hides cards. It does not change what data a client can read; the client data rules
  stay as they are.
- The Client role is never listed, edited or given as a staff role.

## P7: your own Home layout

On the new Home board, "Edit cards" lets each person show, hide and move their cards
(`src/lib/home/layout-prefs.ts`). The layout is kept in this browser, like the saved table views.
"Use the default" goes back to the role's layout. The access boxes still decide which cards a
person can show; a layout only chooses among them.

The old Homes are not retired yet. The board does not yet carry every part of them: the project
lead's action queue and inbox, the super admin's number tiles with Assign client and Assign task,
and the admin's managers table. Each becomes a card first; then the board becomes the default, and
then the old Homes go.
