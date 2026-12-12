CREATE TABLE "notification_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_profile_id" uuid,
	"to_address" text NOT NULL,
	"channel" text NOT NULL,
	"purpose" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"held_at" timestamp with time zone DEFAULT now() NOT NULL,
	"digest_day" text,
	"released_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "notification_holds" ADD CONSTRAINT "notification_holds_recipient_profile_id_profiles_id_fk" FOREIGN KEY ("recipient_profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_holds_pending_idx" ON "notification_holds" USING btree ("released_at","to_address");--> statement-breakpoint
CREATE INDEX "notifications_created_idx" ON "notifications" USING btree ("created_at");