CREATE TABLE "access_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"system_key" text,
	"keys" text[] DEFAULT '{}' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "access_role_id" uuid;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "access_added" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "access_removed" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "access_roles_name_key" ON "access_roles" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "access_roles_system_key_key" ON "access_roles" USING btree ("system_key");