CREATE TABLE "access_change_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_user_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"kind" text DEFAULT 'set' NOT NULL,
	"clone_from" uuid,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "access_client_ids" uuid[];--> statement-breakpoint
CREATE INDEX "access_change_requests_status_idx" ON "access_change_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "access_change_requests_target_idx" ON "access_change_requests" USING btree ("target_user_id");