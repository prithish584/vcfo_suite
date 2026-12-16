# 01 — Architecture of the portal profile

## Shape

```
Suite:  checklist_state
          │  (existing, tested resolvers)
          ▼
        buildDocPackContext()
          │
          ▼
        src/lib/assist-profile/build.ts        ← new, pure
          │  { profile, missing[], schemaVersion }
          ▼
        GET /api/engagements/[id]/assist-profile   ← new route
          │
          ▼
        card agents → live portal browser → MCA
```

## Files

### In `vcfo_suite`

```
src/lib/assist-profile/
  build.ts            # DocPackContext → { profile, missing }
  vocabulary.ts       # every value that must match MCA dropdown text exactly
  types.ts            # AssistProfile and AssistProfileResult typedefs
  build.test.ts       # required
  vocabulary.test.ts  # required
src/lib/api/assist-profile.ts     # loader, mirrors src/lib/api/doc-pack.ts
app/api/engagements/[id]/assist-profile/route.ts
```

No new tables. No migration. No changes under `src/db/` beyond reusing the existing
engagement repository the doc-pack loader already calls.

## Auth and scoping

The route copies `loadDocPack`'s shape exactly: resolve the engagement through the
repository with `AuthContext`, staff only — `super_admin`, `admin`, `manager`,
`intern`. Clients never reach it. A lead sees only engagements they are assigned to,
because the repository already enforces that. Do not add a second access rule here.

## Versioning

`build.ts` exports `ASSIST_PROFILE_SCHEMA_VERSION`. The route returns it. A consumer
records it and refuses a version it does not understand, naming the mismatch. Bump it
whenever the profile shape changes in a way the portal recipes would misread.

## Trade-offs

- **Pure module plus thin route** rather than building the profile in the route:
  keeps it testable without a database.
- **No new storage**: the profile is derived on every request. It is small, and a
  cached copy would go stale the moment a lead edits a step.
