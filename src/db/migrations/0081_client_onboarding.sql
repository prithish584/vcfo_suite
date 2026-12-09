CREATE TABLE "compliance_evidence_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"import_id" uuid,
	"drive_id" text,
	"item_id" text NOT NULL,
	"path" text,
	"name" text,
	"size" bigint,
	"last_modified" timestamp with time zone,
	"c_tag" text,
	"family" text,
	"obligation_id" text,
	"period_key" text,
	"kind" text,
	"extracted" jsonb,
	"instance_id" uuid,
	"outcome" text,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compliance_import_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"act_key" text NOT NULL,
	"form_key" text NOT NULL,
	"target" text NOT NULL,
	"obligation_id" text,
	"activity_key" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compliance_import_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"sheet" text,
	"sheet_index" integer,
	"period" text,
	"row_number" integer,
	"act" text,
	"form" text,
	"section" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"due_raw" text,
	"due_on" date,
	"due_error" text,
	"filed_raw" text,
	"filed_on" date,
	"filed_error" text,
	"publish_filed_on" date,
	"remarks" text,
	"obligation_id" text,
	"activity_key" text,
	"period_key" text,
	"alias_rule" text,
	"instance_id" uuid,
	"outcome" text,
	"message" text
);
--> statement-breakpoint
CREATE TABLE "compliance_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"file_name" text,
	"file_sha256" text,
	"source_drive_id" text,
	"source_item_id" text,
	"status" text DEFAULT 'preview' NOT NULL,
	"summary" jsonb,
	"track_from" date,
	"error" text,
	"created_by" uuid,
	"published_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "engagement_obligations" (
	"engagement_id" uuid NOT NULL,
	"obligation_id" text NOT NULL,
	"mode" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text NOT NULL,
	"note" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "engagement_obligations_engagement_id_obligation_id_pk" PRIMARY KEY("engagement_id","obligation_id")
);
--> statement-breakpoint
CREATE TABLE "engagement_onboarding" (
	"engagement_id" uuid PRIMARY KEY NOT NULL,
	"start_phase" text NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"steps" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"evidence_root_drive_id" text,
	"evidence_root_item_id" text,
	"evidence_root_path" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"live_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "engagements" ADD COLUMN "compliance_start_on" date;--> statement-breakpoint
ALTER TABLE "compliance_instance_proofs" ADD COLUMN "source" text DEFAULT 'upload' NOT NULL;--> statement-breakpoint
ALTER TABLE "compliance_instance_proofs" ADD COLUMN "sharepoint_drive_id" text;--> statement-breakpoint
ALTER TABLE "compliance_instance_proofs" ADD COLUMN "sharepoint_item_id" text;--> statement-breakpoint
ALTER TABLE "compliance_instance_proofs" ADD COLUMN "sharepoint_web_url" text;--> statement-breakpoint
ALTER TABLE "compliance_instance_proofs" ADD COLUMN "source_c_tag" text;--> statement-breakpoint
ALTER TABLE "compliance_evidence_files" ADD CONSTRAINT "compliance_evidence_files_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_evidence_files" ADD CONSTRAINT "compliance_evidence_files_import_id_compliance_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."compliance_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_evidence_files" ADD CONSTRAINT "compliance_evidence_files_instance_id_compliance_instances_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."compliance_instances"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_import_aliases" ADD CONSTRAINT "compliance_import_aliases_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_import_rows" ADD CONSTRAINT "compliance_import_rows_import_id_compliance_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."compliance_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_import_rows" ADD CONSTRAINT "compliance_import_rows_instance_id_compliance_instances_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."compliance_instances"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_imports" ADD CONSTRAINT "compliance_imports_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_imports" ADD CONSTRAINT "compliance_imports_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_imports" ADD CONSTRAINT "compliance_imports_published_by_profiles_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_obligations" ADD CONSTRAINT "engagement_obligations_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_obligations" ADD CONSTRAINT "engagement_obligations_updated_by_profiles_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_onboarding" ADD CONSTRAINT "engagement_onboarding_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_onboarding" ADD CONSTRAINT "engagement_onboarding_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_evidence_files_item_idx" ON "compliance_evidence_files" USING btree ("engagement_id","item_id");--> statement-breakpoint
CREATE INDEX "compliance_evidence_files_import_idx" ON "compliance_evidence_files" USING btree ("import_id");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_import_aliases_act_form_idx" ON "compliance_import_aliases" USING btree ("act_key","form_key");--> statement-breakpoint
CREATE INDEX "compliance_import_rows_import_idx" ON "compliance_import_rows" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "compliance_imports_engagement_idx" ON "compliance_imports" USING btree ("engagement_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_instance_proofs_sharepoint_item_idx" ON "compliance_instance_proofs" USING btree ("instance_id","sharepoint_item_id") WHERE "compliance_instance_proofs"."sharepoint_item_id" IS NOT NULL;