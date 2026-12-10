ALTER TABLE "profiles" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pgcrypto;--> statement-breakpoint
-- Audit I-058: flag only the accounts whose password is still the shared temporary password
-- (SHARED_TEMP_PASSWORD in src/lib/password/temp-password.ts). People who already chose their own
-- password are not asked again. bcryptjs makes "$2a$" hashes, which pgcrypto's crypt() can check.
-- Demo logins are shared on purpose and cannot change their password, so they are left out.
UPDATE "profiles" SET "must_change_password" = true
WHERE "is_demo" = false
  AND "password_hash" LIKE '$2a$%'
  AND crypt('SBC@2026', "password_hash") = "password_hash";
