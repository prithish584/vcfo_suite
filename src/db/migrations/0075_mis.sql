CREATE TABLE "mis_book_editors" (
	"book_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mis_book_editors_book_id_user_id_pk" PRIMARY KEY("book_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "mis_books" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_name" text NOT NULL,
	"engagement_id" uuid,
	"manager_user_id" uuid,
	"currency" text DEFAULT 'INR' NOT NULL,
	"first_month" date,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_cfo_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"month_id" uuid NOT NULL,
	"category" text NOT NULL,
	"flag" text DEFAULT 'info' NOT NULL,
	"text" text NOT NULL,
	"source" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"signal_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"number_check" text,
	"model" text,
	"prompt_version" text,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"accepted_by" uuid,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_email_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"version_id" uuid,
	"to_list" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cc_list" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"bcc_list" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subject" text NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"error" text,
	"sent_by" uuid,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_employee_aliases" (
	"book_id" uuid NOT NULL,
	"alias_key" text NOT NULL,
	"employee_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mis_employee_aliases_book_id_alias_key_pk" PRIMARY KEY("book_id","alias_key")
);
--> statement-breakpoint
CREATE TABLE "mis_employee_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"from_month" date NOT NULL,
	"service_line_id" uuid,
	"sub_line" text,
	"department" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"employee_code" text,
	"name" text NOT NULL,
	"department" text,
	"category" text,
	"service_line_id" uuid,
	"sub_line" text,
	"active" boolean DEFAULT true NOT NULL,
	"left_month" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_ledger_map" (
	"book_id" uuid NOT NULL,
	"ledger_key" text NOT NULL,
	"ledger_name" text NOT NULL,
	"report_head_id" uuid NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mis_ledger_map_book_id_ledger_key_pk" PRIMARY KEY("book_id","ledger_key")
);
--> statement-breakpoint
CREATE TABLE "mis_months" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"month" date NOT NULL,
	"published_version_id" uuid,
	"tally_net_profit" numeric(16, 2),
	"check_notes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"notes_job" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_oh_alloc" (
	"month_id" uuid NOT NULL,
	"service_line_id" uuid NOT NULL,
	"pct" numeric(7, 6) NOT NULL,
	"basis" text,
	CONSTRAINT "mis_oh_alloc_month_id_service_line_id_pk" PRIMARY KEY("month_id","service_line_id")
);
--> statement-breakpoint
CREATE TABLE "mis_report_heads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"service_line_id" uuid,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_service_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'line' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_tb_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"upload_id" uuid NOT NULL,
	"ledger" text NOT NULL,
	"opening" numeric(16, 2) NOT NULL,
	"debit" numeric(16, 2) NOT NULL,
	"credit" numeric(16, 2) NOT NULL,
	"closing" numeric(16, 2) NOT NULL,
	"month_amount" numeric(16, 2) NOT NULL,
	"closing_signed" numeric(16, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mis_timesheet_columns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"column_key" text NOT NULL,
	"column_name" text NOT NULL,
	"kind" text DEFAULT 'customer' NOT NULL,
	"customer_name" text
);
--> statement-breakpoint
CREATE TABLE "mis_timesheet_hours" (
	"row_id" uuid NOT NULL,
	"column_name" text NOT NULL,
	"hours" numeric(8, 2) NOT NULL,
	CONSTRAINT "mis_timesheet_hours_row_id_column_name_pk" PRIMARY KEY("row_id","column_name")
);
--> statement-breakpoint
CREATE TABLE "mis_timesheet_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"upload_id" uuid NOT NULL,
	"source_row" integer NOT NULL,
	"employee_id" uuid,
	"raw_code" text,
	"raw_name" text NOT NULL,
	"gross" numeric(16, 2),
	"timesheet_hours" numeric(8, 2)
);
--> statement-breakpoint
CREATE TABLE "mis_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"month_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"file_name" text NOT NULL,
	"storage_key" text NOT NULL,
	"sheet_name" text,
	"stats" jsonb NOT NULL,
	"status" text DEFAULT 'staged' NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mis_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"month_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"published_by" uuid,
	"published_by_name" text DEFAULT '' NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mis_book_editors" ADD CONSTRAINT "mis_book_editors_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_book_editors" ADD CONSTRAINT "mis_book_editors_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_book_editors" ADD CONSTRAINT "mis_book_editors_added_by_profiles_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_books" ADD CONSTRAINT "mis_books_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_books" ADD CONSTRAINT "mis_books_manager_user_id_profiles_id_fk" FOREIGN KEY ("manager_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_books" ADD CONSTRAINT "mis_books_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_cfo_notes" ADD CONSTRAINT "mis_cfo_notes_month_id_mis_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."mis_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_cfo_notes" ADD CONSTRAINT "mis_cfo_notes_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_cfo_notes" ADD CONSTRAINT "mis_cfo_notes_accepted_by_profiles_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_email_sends" ADD CONSTRAINT "mis_email_sends_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_email_sends" ADD CONSTRAINT "mis_email_sends_version_id_mis_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."mis_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_email_sends" ADD CONSTRAINT "mis_email_sends_sent_by_profiles_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_employee_aliases" ADD CONSTRAINT "mis_employee_aliases_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_employee_aliases" ADD CONSTRAINT "mis_employee_aliases_employee_id_mis_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."mis_employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_employee_periods" ADD CONSTRAINT "mis_employee_periods_employee_id_mis_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."mis_employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_employee_periods" ADD CONSTRAINT "mis_employee_periods_service_line_id_mis_service_lines_id_fk" FOREIGN KEY ("service_line_id") REFERENCES "public"."mis_service_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_employee_periods" ADD CONSTRAINT "mis_employee_periods_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_employees" ADD CONSTRAINT "mis_employees_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_employees" ADD CONSTRAINT "mis_employees_service_line_id_mis_service_lines_id_fk" FOREIGN KEY ("service_line_id") REFERENCES "public"."mis_service_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_ledger_map" ADD CONSTRAINT "mis_ledger_map_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_ledger_map" ADD CONSTRAINT "mis_ledger_map_report_head_id_mis_report_heads_id_fk" FOREIGN KEY ("report_head_id") REFERENCES "public"."mis_report_heads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_ledger_map" ADD CONSTRAINT "mis_ledger_map_updated_by_profiles_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_months" ADD CONSTRAINT "mis_months_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_oh_alloc" ADD CONSTRAINT "mis_oh_alloc_month_id_mis_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."mis_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_oh_alloc" ADD CONSTRAINT "mis_oh_alloc_service_line_id_mis_service_lines_id_fk" FOREIGN KEY ("service_line_id") REFERENCES "public"."mis_service_lines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_report_heads" ADD CONSTRAINT "mis_report_heads_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_report_heads" ADD CONSTRAINT "mis_report_heads_service_line_id_mis_service_lines_id_fk" FOREIGN KEY ("service_line_id") REFERENCES "public"."mis_service_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_service_lines" ADD CONSTRAINT "mis_service_lines_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_tb_lines" ADD CONSTRAINT "mis_tb_lines_upload_id_mis_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."mis_uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_timesheet_columns" ADD CONSTRAINT "mis_timesheet_columns_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_timesheet_hours" ADD CONSTRAINT "mis_timesheet_hours_row_id_mis_timesheet_rows_id_fk" FOREIGN KEY ("row_id") REFERENCES "public"."mis_timesheet_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_timesheet_rows" ADD CONSTRAINT "mis_timesheet_rows_upload_id_mis_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."mis_uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_timesheet_rows" ADD CONSTRAINT "mis_timesheet_rows_employee_id_mis_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."mis_employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_uploads" ADD CONSTRAINT "mis_uploads_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_uploads" ADD CONSTRAINT "mis_uploads_month_id_mis_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."mis_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_uploads" ADD CONSTRAINT "mis_uploads_uploaded_by_profiles_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_versions" ADD CONSTRAINT "mis_versions_book_id_mis_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."mis_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_versions" ADD CONSTRAINT "mis_versions_month_id_mis_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."mis_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mis_versions" ADD CONSTRAINT "mis_versions_published_by_profiles_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mis_book_editors_user_idx" ON "mis_book_editors" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mis_books_manager_idx" ON "mis_books" USING btree ("manager_user_id");--> statement-breakpoint
CREATE INDEX "mis_cfo_notes_month_idx" ON "mis_cfo_notes" USING btree ("month_id","status");--> statement-breakpoint
CREATE INDEX "mis_email_sends_book_idx" ON "mis_email_sends" USING btree ("book_id","sent_at");--> statement-breakpoint
CREATE INDEX "mis_employee_aliases_employee_idx" ON "mis_employee_aliases" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "mis_employee_periods_employee_idx" ON "mis_employee_periods" USING btree ("employee_id","from_month");--> statement-breakpoint
CREATE UNIQUE INDEX "mis_employees_book_code_idx" ON "mis_employees" USING btree ("book_id","employee_code");--> statement-breakpoint
CREATE UNIQUE INDEX "mis_months_book_month_idx" ON "mis_months" USING btree ("book_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "mis_report_heads_book_name_idx" ON "mis_report_heads" USING btree ("book_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "mis_service_lines_book_code_idx" ON "mis_service_lines" USING btree ("book_id","code");--> statement-breakpoint
CREATE INDEX "mis_tb_lines_upload_idx" ON "mis_tb_lines" USING btree ("upload_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mis_timesheet_columns_book_key_idx" ON "mis_timesheet_columns" USING btree ("book_id","column_key");--> statement-breakpoint
CREATE INDEX "mis_timesheet_rows_upload_idx" ON "mis_timesheet_rows" USING btree ("upload_id");--> statement-breakpoint
CREATE INDEX "mis_uploads_month_idx" ON "mis_uploads" USING btree ("month_id","kind","status");--> statement-breakpoint
CREATE UNIQUE INDEX "mis_versions_month_seq_idx" ON "mis_versions" USING btree ("month_id","seq");--> statement-breakpoint
CREATE INDEX "mis_versions_book_idx" ON "mis_versions" USING btree ("book_id","published_at");