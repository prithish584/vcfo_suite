-- Sidebar order (14 Dec 2026): each person's own order of sidebar rows, one list per sidebar.
-- New table only. Additive.
CREATE TABLE "sidebar_prefs" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"nav_order" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sidebar_prefs" ADD CONSTRAINT "sidebar_prefs_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;