ALTER TABLE "ask_answer_feedback" ADD COLUMN "engagement_id" uuid;--> statement-breakpoint
ALTER TABLE "ask_answer_feedback" ADD COLUMN "audience" text DEFAULT 'staff' NOT NULL;--> statement-breakpoint
ALTER TABLE "ask_answer_feedback" ADD COLUMN "review_status" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "ask_answer_feedback" ADD COLUMN "memory_id" uuid;--> statement-breakpoint
ALTER TABLE "ask_answer_feedback" ADD COLUMN "reviewed_by_id" uuid;--> statement-breakpoint
ALTER TABLE "ask_answer_feedback" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ask_answer_feedback" ADD CONSTRAINT "ask_answer_feedback_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ask_answer_feedback" ADD CONSTRAINT "ask_answer_feedback_reviewed_by_id_profiles_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ask_answer_feedback_review_idx" ON "ask_answer_feedback" USING btree ("vote","review_status","created_at");--> statement-breakpoint
-- Backfill: the project of each vote's conversation, and whether a client gave it.
UPDATE "ask_answer_feedback" f SET "engagement_id" = c."engagement_id"
FROM "ask_messages" m JOIN "ask_conversations" c ON c."id" = m."conversation_id"
WHERE f."message_id" = m."id" AND f."engagement_id" IS NULL;--> statement-breakpoint
UPDATE "ask_answer_feedback" f SET "audience" = 'client'
FROM "profiles" p WHERE p."id" = f."profile_id" AND p."role" = 'client';
