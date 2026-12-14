CREATE TABLE "tds_certificate_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"upload_id" uuid NOT NULL,
	"engagement_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"storage_path" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"pan_override" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tds_certificate_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"pan" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"kind" text DEFAULT 'vendor' NOT NULL,
	"auto_share" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tds_certificate_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"recipient_id" uuid,
	"recipient_name" text NOT NULL,
	"to_email" text NOT NULL,
	"pan" text NOT NULL,
	"mode" text NOT NULL,
	"status" text DEFAULT 'awaiting' NOT NULL,
	"requested_by" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"sent_from" text,
	"sent_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "tds_certificate_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"form" text NOT NULL,
	"fy" text NOT NULL,
	"quarter" text DEFAULT '' NOT NULL,
	"file_name" text NOT NULL,
	"source" text NOT NULL,
	"sharepoint_item_id" text,
	"sharepoint_url" text,
	"sharepoint_note" text,
	"status" text DEFAULT 'staged' NOT NULL,
	"pdf_count" integer DEFAULT 0 NOT NULL,
	"skipped" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"uploaded_by" uuid,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "tds_certificate_files" ADD CONSTRAINT "tds_certificate_files_upload_id_tds_certificate_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."tds_certificate_uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_files" ADD CONSTRAINT "tds_certificate_files_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_recipients" ADD CONSTRAINT "tds_certificate_recipients_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_recipients" ADD CONSTRAINT "tds_certificate_recipients_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_recipients" ADD CONSTRAINT "tds_certificate_recipients_updated_by_profiles_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_shares" ADD CONSTRAINT "tds_certificate_shares_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_shares" ADD CONSTRAINT "tds_certificate_shares_file_id_tds_certificate_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."tds_certificate_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_shares" ADD CONSTRAINT "tds_certificate_shares_recipient_id_tds_certificate_recipients_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."tds_certificate_recipients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_shares" ADD CONSTRAINT "tds_certificate_shares_requested_by_profiles_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_shares" ADD CONSTRAINT "tds_certificate_shares_decided_by_profiles_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_uploads" ADD CONSTRAINT "tds_certificate_uploads_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_uploads" ADD CONSTRAINT "tds_certificate_uploads_uploaded_by_profiles_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_certificate_uploads" ADD CONSTRAINT "tds_certificate_uploads_decided_by_profiles_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tds_certificate_files_upload_idx" ON "tds_certificate_files" USING btree ("upload_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tds_certificate_recipients_pan_uq" ON "tds_certificate_recipients" USING btree ("engagement_id","pan");--> statement-breakpoint
CREATE INDEX "tds_certificate_shares_engagement_idx" ON "tds_certificate_shares" USING btree ("engagement_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "tds_certificate_shares_live_uq" ON "tds_certificate_shares" USING btree ("file_id","to_email") WHERE status in ('awaiting', 'sending', 'sent');--> statement-breakpoint
CREATE INDEX "tds_certificate_uploads_period_idx" ON "tds_certificate_uploads" USING btree ("engagement_id","form","fy","quarter");