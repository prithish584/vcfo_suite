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
- Create or remove a firm admin.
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
