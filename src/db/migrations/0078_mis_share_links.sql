CREATE TABLE "mis_share_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"month_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"view_count" integer DEFAULT 0 NOT NULL,
	"last_viewed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_share_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"viewed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mis_share_links" ADD CONSTRAINT "mis_share_links_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_share_links" ADD CONSTRAINT "mis_share_links_month_id_mis_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."mis_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_share_links" ADD CONSTRAINT "mis_share_links_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_share_views" ADD CONSTRAINT "mis_share_views_link_id_mis_share_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."mis_share_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mis_share_links_token_idx" ON "mis_share_links" USING btree ("token");--> statement-breakpoint
CREATE INDEX "mis_share_links_month_idx" ON "mis_share_links" USING btree ("month_id");--> statement-breakpoint
CREATE INDEX "mis_share_views_link_idx" ON "mis_share_views" USING btree ("link_id","viewed_at");