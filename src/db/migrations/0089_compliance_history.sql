CREATE TABLE "compliance_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"obligation_id" text NOT NULL,
	"period_key" text NOT NULL,
	"period_label" text NOT NULL,
	"period_start" date,
	"period_end" date,
	"filed_on" date,
	"reference" text,
	"proof_url" text,
	"note" text,
	"source" text NOT NULL,
	"import_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "compliance_history" ADD CONSTRAINT "compliance_history_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_history" ADD CONSTRAINT "compliance_history_import_id_compliance_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."compliance_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_history" ADD CONSTRAINT "compliance_history_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_history_engagement_period_idx" ON "compliance_history" USING btree ("engagement_id","period_key");