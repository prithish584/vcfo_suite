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
