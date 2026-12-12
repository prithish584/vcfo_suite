# Access control: module boxes per person

Owner request, 2026-12-10. MIS, profitability and receivables were tied to fixed roles.
The owner wants to choose, per person, which modules they can use.

## The idea

Two questions, kept apart (the Zoho way):

```
  LEVEL (database role)            ACCESS (module boxes)
  whose data do you see?           which modules can you use?

  admin   -> every client          [x] MIS view   [x] MIS edit
  manager -> their team's clients  [x] Receivables view
  intern  -> assigned clients      [ ] Budgets ...
  (Project lead)
```

- The level stays as it is. It is the data scope.
- The level also caps the boxes. A box above the level is grey with the reason.
- An access role is a named set of boxes. Three system roles exist: Admin, Manager, Project lead.
- The admin can create more roles, such as "MIS viewer".
- Each person has one access role plus their own extras (+) and removals (−).

```
  person's boxes = role boxes + person extras − person removals
                   (then cut to what the level allows)
```

## Keys

A box is a key: `<module>.<action>`. Actions are view, edit, approve, delete and export.
The catalog is `src/lib/access/catalog.ts`. It lists every module, its actions,
the lowest level for each action, its pages and its API paths.

- Ticking any action ticks View too.
- Some modules need another: Profitability and Salaries need MIS View.
- super_admin has every key. Client, partner and developer logins are outside the catalog.

## Where it is checked

```
  browser                       server
  -------                       ------
  sidebar hides modules         proxy.ts stamps x-vcfo-path, x-vcfo-method
  AccessGate on each page       guards.ts maps path + method to a key
  MIS tabs and sections         403 "no_access:<key>" when the key is missing
```

- The server gate is the real lock. One gate covers every API route.
- Paths not in the catalog (Today, Work, notifications, own account) stay open.
- The sidebar and page gate only hide. They read `/api/access/me`.
- The guard caches a person's keys for 3 seconds. Saving access clears the cache.

## Who can do what with access

- Only a firm-wide admin (and the super admin) can edit roles or a person's boxes.
- An admin can only give boxes they hold themselves. The super admin has no cap.
- Nobody edits their own access or the super admin's.
- System roles cannot be renamed or deleted. A role in use cannot be deleted.
- An admin cannot remove the access boxes from the Admin role.
- Every change writes an audit event (`access.role.*`, `access.person.update`).

## Screens

```
  Firm settings > Access and roles
  +--------------------------------------------------+
  | Role           People  Modules                    |
  | Project lead [System]  9   24/33   edit copy      |
  | Manager      [System]  6   27/33   edit copy      |
  | Admin        [System]  4   33/33   edit copy      |
  | MIS viewer             1    2/33   edit copy del  |
  +--------------------------------------------------+

  People > Create person            People > row menu > Access
  level tabs, name, email ...       role select, Reset to role,
  Access role [Project lead v]      the same grid, + and − marks
  grid with defaults ticked
```

## Limits

- Profitability is hidden in the browser only. The MIS month data still carries it.
- Salaries are locked on the server (the book route and the export).
- A new module must be added to the catalog. Its system-role defaults come from the catalog.

## Data

Migration `0085_access_control`: table `access_roles`, and on `profiles` the columns
`access_role_id`, `access_added` and `access_removed`. Additive only.
