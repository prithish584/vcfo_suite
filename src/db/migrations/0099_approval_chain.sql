CREATE TABLE "compliance_client_approval_rules" (
	"engagement_id" uuid NOT NULL,
	"obligation_id" text NOT NULL,
	"route" text DEFAULT 'direct' NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "review_step" text;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "admin_route" text;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "manager_approved_by" uuid;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "manager_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "admin_approved_by" uuid;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "admin_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "client_approved_by" uuid;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "client_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "client_note" text;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "filing_on" date;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "filing_sent_by" uuid;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD COLUMN "filing_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "compliance_tasks" ADD COLUMN "submitted_by" uuid;--> statement-breakpoint
ALTER TABLE "compliance_tasks" ADD COLUMN "review_step" text;--> statement-breakpoint
ALTER TABLE "compliance_tasks" ADD COLUMN "manager_approved_by" uuid;--> statement-breakpoint
ALTER TABLE "compliance_tasks" ADD COLUMN "manager_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "compliance_client_approval_rules" ADD CONSTRAINT "compliance_client_approval_rules_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_client_approval_rules" ADD CONSTRAINT "compliance_client_approval_rules_updated_by_profiles_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_client_approval_rules_uq" ON "compliance_client_approval_rules" USING btree ("engagement_id","obligation_id");--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD CONSTRAINT "compliance_instance_workflow_manager_approved_by_profiles_id_fk" FOREIGN KEY ("manager_approved_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD CONSTRAINT "compliance_instance_workflow_admin_approved_by_profiles_id_fk" FOREIGN KEY ("admin_approved_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD CONSTRAINT "compliance_instance_workflow_client_approved_by_profiles_id_fk" FOREIGN KEY ("client_approved_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_instance_workflow" ADD CONSTRAINT "compliance_instance_workflow_filing_sent_by_profiles_id_fk" FOREIGN KEY ("filing_sent_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_tasks" ADD CONSTRAINT "compliance_tasks_submitted_by_profiles_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_tasks" ADD CONSTRAINT "compliance_tasks_manager_approved_by_profiles_id_fk" FOREIGN KEY ("manager_approved_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;