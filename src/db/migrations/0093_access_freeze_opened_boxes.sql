-- Zoho-style profiles, Z4: a few boxes that only a higher role could hold before can now be given to
-- any role (Onboarding, Agent results, Announcements and Knowledge bank editing, Growth). Before Z4,
-- such a key on a lower-role person's profile or extra boxes was silently dropped. To keep day-one
-- access exactly as it was, every Project lead or Project manager who would now gain one of those
-- keys gets it in their own removed boxes. An admin can tick it again on purpose.
WITH "opened" ("role", "key") AS (
  SELECT 'intern', unnest(ARRAY['onboarding.view','onboarding.edit','onboarding.create','agent_results.view','announcements.edit','announcements.create','knowledge_bank.edit','knowledge_bank.create','growth.view','growth.edit','growth.create'])
  UNION ALL
  SELECT 'manager', unnest(ARRAY['agent_results.view','growth.view','growth.edit','growth.create'])
),
"held" AS (
  SELECT p."id", o."key"
  FROM "profiles" p
  JOIN "opened" o ON o."role" = p."role"::text
  WHERE NOT (o."key" = ANY(p."access_removed"))
    AND (
      o."key" = ANY(p."access_added")
      OR o."key" = ANY(COALESCE(
        (SELECT r."keys" FROM "access_roles" r WHERE r."id" = p."access_role_id"),
        (SELECT r."keys" FROM "access_roles" r WHERE r."system_key" = p."role"::text),
        ARRAY[]::text[]
      ))
    )
),
"frozen" AS (
  SELECT "id", array_agg(DISTINCT "key" ORDER BY "key") AS "keys" FROM "held" GROUP BY "id"
)
UPDATE "profiles" p SET "access_removed" = p."access_removed" || f."keys"
FROM "frozen" f WHERE p."id" = f."id";
