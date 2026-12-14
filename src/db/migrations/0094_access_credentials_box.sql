-- Client credentials box (credentials.view / .edit), 14 Dec 2026. Profiles (access_roles) store
-- their keys, so the box is added here to keep day-one access exactly as it was: every staff
-- profile saw and changed client credentials before. System staff profiles and every custom
-- profile get both actions; the admin then unticks them where staff should not see passwords.
-- The Client profile is not touched (clients use the manager-approved OTP).
UPDATE "access_roles" SET "keys" = array_append("keys", 'credentials.view')
WHERE ("system_key" IN ('intern', 'manager', 'admin') OR "system_key" IS NULL) AND NOT ('credentials.view' = ANY("keys"));--> statement-breakpoint
UPDATE "access_roles" SET "keys" = array_append("keys", 'credentials.edit')
WHERE ("system_key" IN ('intern', 'manager', 'admin') OR "system_key" IS NULL) AND NOT ('credentials.edit' = ANY("keys"));
