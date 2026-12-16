CREATE TABLE "branch_registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"scope_key" text NOT NULL,
	"item" text NOT NULL,
	"number" text,
	"registered_on" date,
	"status" text DEFAULT 'needed' NOT NULL,
	"note" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "branch_scope" (
	"engagement_id" uuid NOT NULL,
	"scope_key" text NOT NULL,
	"obligation_id" text NOT NULL,
	"mode" text NOT NULL,
	"params" jsonb,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_scope_engagement_id_scope_key_obligation_id_pk" PRIMARY KEY("engagement_id","scope_key","obligation_id")
);
--> statement-breakpoint
CREATE TABLE "engagement_branches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'office' NOT NULL,
	"state_code" text NOT NULL,
	"city" text,
	"address" text,
	"opened_on" date,
	"closed_on" date,
	"staff_count" integer,
	"contract_staff_count" integer,
	"is_head_office" boolean DEFAULT false NOT NULL,
	"gstin" text,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "compliance_instances_dedupe_idx";--> statement-breakpoint
ALTER TABLE "compliance_instances" ADD COLUMN "branch_key" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_registrations" ADD CONSTRAINT "branch_registrations_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_scope" ADD CONSTRAINT "branch_scope_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_branches" ADD CONSTRAINT "engagement_branches_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "branch_registrations_item_idx" ON "branch_registrations" USING btree ("engagement_id","scope_key","item");--> statement-breakpoint
CREATE INDEX "engagement_branches_engagement_idx" ON "engagement_branches" USING btree ("engagement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "engagement_branches_name_idx" ON "engagement_branches" USING btree ("engagement_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "engagement_branches_head_office_idx" ON "engagement_branches" USING btree ("engagement_id") WHERE "engagement_branches"."is_head_office";--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_instances_dedupe_idx" ON "compliance_instances" USING btree ("engagement_id","obligation_id","due_date","period_label","branch_key");