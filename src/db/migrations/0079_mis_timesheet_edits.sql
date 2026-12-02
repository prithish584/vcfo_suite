ALTER TABLE "mis_timesheet_rows" ADD COLUMN "staff_kind" text;--> statement-breakpoint
ALTER TABLE "mis_timesheet_rows" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mis_timesheet_rows" ADD COLUMN "edited_by" uuid;--> statement-breakpoint
ALTER TABLE "mis_timesheet_rows" ADD CONSTRAINT "mis_timesheet_rows_edited_by_profiles_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;