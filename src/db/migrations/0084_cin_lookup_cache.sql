CREATE TABLE "cin_lookup_cache" (
	"cin" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"source" text DEFAULT 'falcon' NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fetched_by" uuid
);
