CREATE TABLE "mis_late_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"month_id" uuid NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" uuid,
	"requested_by_name" text DEFAULT '' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_by_name" text DEFAULT '' NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "mis_months" ADD COLUMN "closed_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "mis_months" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mis_late_requests" ADD CONSTRAINT "mis_late_requests_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_late_requests" ADD CONSTRAINT "mis_late_requests_month_id_mis_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."mis_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_late_requests" ADD CONSTRAINT "mis_late_requests_requested_by_profiles_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_late_requests" ADD CONSTRAINT "mis_late_requests_decided_by_profiles_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mis_late_requests_month_idx" ON "mis_late_requests" USING btree ("month_id","status");