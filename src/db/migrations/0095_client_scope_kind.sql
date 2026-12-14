-- Scope tab (14 Dec 2026): engagement_obligations also holds registration steps and services switched
-- on or off for one client. Every existing row is a compliance obligation, so the default keeps them as
-- they are. Additive only.
ALTER TABLE "engagement_obligations" ADD COLUMN "kind" text DEFAULT 'compliance' NOT NULL;