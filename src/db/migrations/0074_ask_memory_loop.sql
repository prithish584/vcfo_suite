CREATE TABLE "ask_eval_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"memory_id" uuid NOT NULL,
	"shell" text DEFAULT 'admin' NOT NULL,
	"question" text NOT NULL,
	"expect" text NOT NULL,
	"avoid" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_result" text,
	"last_run_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ask_memories" DROP CONSTRAINT "ask_memories_key_uq";--> statement-breakpoint
ALTER TABLE "ask_answer_feedback" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "ask_conversations" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "ask_conversations" ADD COLUMN "summary_through_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ask_messages" ADD COLUMN "memory_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "ask_changeset_rows" ADD COLUMN "model_value" jsonb;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD COLUMN "engagement_id" uuid;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD COLUMN "agent_id" text;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD COLUMN "enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD COLUMN "source_message_id" uuid;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD COLUMN "source_row_id" uuid;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ask_eval_cases" ADD CONSTRAINT "ask_eval_cases_memory_id_ask_memories_id_fk" FOREIGN KEY ("memory_id") REFERENCES "public"."ask_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ask_eval_cases_memory_idx" ON "ask_eval_cases" USING btree ("memory_id");--> statement-breakpoint
ALTER TABLE "ask_memories" ADD CONSTRAINT "ask_memories_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD CONSTRAINT "ask_memories_source_message_id_ask_messages_id_fk" FOREIGN KEY ("source_message_id") REFERENCES "public"."ask_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ask_memories" ADD CONSTRAINT "ask_memories_source_row_id_ask_changeset_rows_id_fk" FOREIGN KEY ("source_row_id") REFERENCES "public"."ask_changeset_rows"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ask_memories_status_idx" ON "ask_memories" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "ask_memories_engagement_idx" ON "ask_memories" USING btree ("engagement_id");--> statement-breakpoint
CREATE INDEX "ask_memories_source_message_idx" ON "ask_memories" USING btree ("source_message_id");--> statement-breakpoint
CREATE INDEX "ask_memories_source_row_idx" ON "ask_memories" USING btree ("source_row_id");--> statement-breakpoint
ALTER TABLE "ask_memories" ADD CONSTRAINT "ask_memories_scope_key_uq" UNIQUE NULLS NOT DISTINCT("kind","profile_id","engagement_id","agent_id","key");