-- Zoho-style profiles, Z2: the new "Company setup forms" box (company_setup.view / .edit). Profiles
-- (access_roles) store their keys, so the box is added here to keep day-one access exactly as it
-- was: the Project lead profile fills the company setup steps, every staff profile reads them, and
-- a custom profile used by a project lead keeps filling them. The Client profile is not touched.
UPDATE "access_roles" SET "keys" = array_append("keys", 'company_setup.view')
WHERE "system_key" IN ('intern', 'manager', 'admin') AND NOT ('company_setup.view' = ANY("keys"));--> statement-breakpoint
UPDATE "access_roles" SET "keys" = array_append("keys", 'company_setup.edit')
WHERE "system_key" = 'intern' AND NOT ('company_setup.edit' = ANY("keys"));--> statement-breakpoint
UPDATE "access_roles" SET "keys" = array_append("keys", 'company_setup.view')
WHERE "system_key" IS NULL AND 'incorporation.view' = ANY("keys") AND NOT ('company_setup.view' = ANY("keys"));--> statement-breakpoint
UPDATE "access_roles" SET "keys" = array_append("keys", 'company_setup.edit')
WHERE "system_key" IS NULL AND NOT ('company_setup.edit' = ANY("keys"))
  AND "id" IN (SELECT "access_role_id" FROM "profiles" WHERE "role" = 'intern' AND "access_role_id" IS NOT NULL);
