CREATE TABLE "sharepoint_mirrors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"area" text NOT NULL,
	"s3_key" text NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text,
	"size_bytes" integer,
	"sha256" text,
	"label" text,
	"period_date" date,
	"detail" jsonb,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"target_path" text,
	"drive_id" text,
	"item_id" text,
	"web_url" text,
	"error" text,
	"queued_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "sharepoint_mirrors" ADD CONSTRAINT "sharepoint_mirrors_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sharepoint_mirrors_object" ON "sharepoint_mirrors" USING btree ("engagement_id","s3_key");--> statement-breakpoint
CREATE INDEX "sharepoint_mirrors_status" ON "sharepoint_mirrors" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "sharepoint_mirrors_sha" ON "sharepoint_mirrors" USING btree ("engagement_id","sha256");