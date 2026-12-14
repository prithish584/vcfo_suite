-- Zoho-style profiles, Z1: the new Create box. Every module with Edit now has Create, and Create
-- starts ticked wherever Edit is ticked, so nobody gains or loses access. Profiles (access_roles)
-- and each person's own extra and removed boxes get `<module>.create` beside each `<module>.edit`.
-- Unknown keys (a module with no Create box) are ignored when read, so this is safe for every key.
UPDATE "access_roles" SET "keys" = "keys" || ARRAY(
  SELECT replace(k, '.edit', '.create') FROM unnest("keys") AS k
  WHERE k LIKE '%.edit' AND NOT (replace(k, '.edit', '.create') = ANY("keys"))
)
WHERE EXISTS (SELECT 1 FROM unnest("keys") AS k WHERE k LIKE '%.edit');--> statement-breakpoint
UPDATE "profiles" SET "access_added" = "access_added" || ARRAY(
  SELECT replace(k, '.edit', '.create') FROM unnest("access_added") AS k
  WHERE k LIKE '%.edit' AND NOT (replace(k, '.edit', '.create') = ANY("access_added"))
)
WHERE EXISTS (SELECT 1 FROM unnest("access_added") AS k WHERE k LIKE '%.edit');--> statement-breakpoint
UPDATE "profiles" SET "access_removed" = "access_removed" || ARRAY(
  SELECT replace(k, '.edit', '.create') FROM unnest("access_removed") AS k
  WHERE k LIKE '%.edit' AND NOT (replace(k, '.edit', '.create') = ANY("access_removed"))
)
WHERE EXISTS (SELECT 1 FROM unnest("access_removed") AS k WHERE k LIKE '%.edit');
