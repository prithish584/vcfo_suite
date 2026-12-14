# Access control: Zoho-style profiles (Z1 to Z6)

Owner decision, 2026-12-14: "Same screens for everyone. The admin decides who can use which
modules, with which access (view, create, edit, delete, approve), like Zoho." This page says
how VCFO Suite does that today. PLAN.md and ONE-APP.md describe the earlier steps.

## Two questions, kept apart

```
  ROLE (profiles.role)                PROFILE (access_roles row)
  whose clients do you see?           which boxes do you hold?

  admin   -> every client             Admin, Manager, Project lead (built in)
  manager -> their team's clients     + any profile the admin creates,
  intern  -> assigned clients           e.g. "Project lead plus"
  (Project lead)
```

- The role decides the data scope. The profile decides the boxes.
- A person's boxes = profile boxes + their own extras (+) − their own removals (−).
- A box is a key, `<module>.<action>`, from `src/lib/access/catalog.ts`.
- The super admin holds every box. Client, partner and developer logins are outside profiles.

## What each PR added

| PR | Step | What it does |
|----|------|--------------|
| #178 | Z1 | The word "profile" on screens; the Create box; no box greyed out by the role alone; delete a profile only after moving its people |
| #180 | Z2 | The "Company setup forms" box (who fills the 12 shared company setup steps) |
| #181 | Z3 | The Approve box decides who approves; nobody approves their own work |
| #183 | Z4 | A box opens its own screens and buttons for any role (five modules); day-one freeze migration 0093 |
| #184 | Z5 | The Access log names the box that allowed each action and the person's profile |
| Z6 | Z6 | This page, and the written list of the default profiles |

## Boxes any role can hold, and boxes that keep a role

`levelCapFor` in the catalog decides. Open modules can be given to any role; the role still
scopes whose clients the person sees. Capped modules keep the role they had before profiles,
and the admin screen shows a lock with the role they need.

| Kept to a role (capped) | Why |
|---|---|
| Profiles and roles, People | They can raise a person's own power |
| Firm health, Risks, Partner reports, Agent settings, Ask VCFO sources, Firm settings, Integrations | Their code reads whole-firm staff lists or settings that only firm admins may call |
| Approvals, Watch, Delete a client | Their code still checks the role; each opens in a later PR |

Growth is open but shows a **Whole firm** tag: its screen is not limited to the person's own clients.

## Where a box is checked

1. **The page and API gate** (`signedIn` in `src/auth/guards.ts`): every API path maps to a box
   (`src/lib/access/paths.ts`). Without the box the answer is `403 no_access:<key>`.
2. **Role guards** (`requireAdmin`, `requireAdminOrManager`, `requireAnyRole`): for the modules in
   `BOX_PASS_MODULES` (`src/lib/access/box-pass.ts`), holding the request's box passes the role
   guard. Bulk project import (`/api/onboarding/bulk`) never opens. `requireSuperAdmin` never opens.
3. **Repositories** call `holdsBox(ctx, key)` before their first query, so a script or a job that
   skips the guard is checked too. With no keys loaded, the default profile of the role decides.

## Day-one parity

The rule: on the day profiles ship, nobody gains or loses anything.

- `src/lib/access/default-profiles.test.ts` writes out each default profile. A change to a
  default profile changes that list and shows in review.
- `src/lib/access/box-pass.test.ts` checks every role-guarded API route: a role that holds a box
  by default already passes that route's role guard.
- Migration `0093_access_freeze_opened_boxes` puts into a person's removals any newly opened box
  their old profile or extras held, because before Z4 it was silently dropped.

## The Access log

Every audit row written during an API request by a staff person carries
`metadata.access = { box, byBox, profileId, profile }`. The row's panel shows it as
"Allowed by: Growth: Edit box (given on the profile, not by the role) · profile Project lead plus".
Profile and person changes name the boxes given and taken in plain words.

## Open questions for the owner

- A Credentials box, so the admin decides which staff see client passwords (today every staff
  person on a client sees them).
- One code to unlock all of a client's saved passwords, instead of one per password.
