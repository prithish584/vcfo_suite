/**
 * Client onboarding (9 Dec 2026, migration 0081_client_onboarding). Re-exported from src/db/schema.ts
 * so drizzle-kit and the repositories see one schema. Additive only: new tables, and new nullable or
 * defaulted columns on old ones (`engagements.compliance_start_on`, the SharePoint columns of
 * `compliance_instance_proofs`).
 *
 * Circular import note: this file is evaluated BEFORE schema.ts's body, so `profiles`, `engagements`
 * and `complianceInstances` may only be touched lazily, inside `.references(() => base.x.id)` callbacks.
 *
 * Obligation ids are text slugs like `compliance_obligations.id`, but they carry no foreign key here.
 * The obligation library is seeded lazily when a calendar is generated, so a profile or an import may
 * name an obligation before its row exists.
 *
 * Tables:
 *  - engagement_onboarding       — one row per project being onboarded: start phase, step status, the
 *                                  SharePoint evidence root, and when it went live.
 *  - engagement_obligations      — the project's scope: obligations, registrations and services switched
 *                                  on or off by hand, from registrations or from the tracker (`kind`).
 *  - compliance_imports          — one uploaded tracker workbook or one evidence crawl, preview to publish.
 *  - compliance_import_rows      — each tracker row of an import and what publishing does with it.
 *  - compliance_import_aliases   — firm-wide: a tracker's act and form text mapped to an obligation,
 *                                  an activity, or ignored. Remembered across clients.
 *  - compliance_evidence_files   — each SharePoint file the evidence crawl saw, and its outcome.
 *  - compliance_history          — filings done before the go-live month (migration 0089), kept as a
 *                                  record only. They never become calendar rows, tasks or reminders.
 */
import { bigint, boolean, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import * as base from './schema';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/** The phase an existing client joins at. */
export type OnboardingStartPhase = 'incorporation' | 'registrations' | 'compliances';
export type OnboardingStatus = 'in_progress' | 'live';
export type OnboardingStepKeyDb = 'start' | 'registrations' | 'profile' | 'calendar' | 'import' | 'history' | 'evidence' | 'live';
export type OnboardingStepStatus = 'todo' | 'done' | 'skipped';
export type OnboardingStepEntry = { status: OnboardingStepStatus; at?: string; by?: string; note?: string };
export type OnboardingSteps = { [K in OnboardingStepKeyDb]?: OnboardingStepEntry };

export type EngagementObligationMode = 'include' | 'exclude';
export type EngagementObligationSource = 'profile' | 'registrations' | 'tracker';
/**
 * What a row switches (Scope tab, migration 0095): a catalogue obligation (`compliance`), one of the
 * registration steps (`registration`, the step id such as `reg-15`) or a service the firm does for the
 * client (`service`, such as `mis`) or a post-incorporation step (`step`, such as `post-7`). The id sits in
 * `obligation_id` for every kind.
 */
export type EngagementScopeKind = 'compliance' | 'registration' | 'service' | 'step';

export type ComplianceImportKind = 'tracker' | 'evidence';
export type ComplianceImportStatus = 'preview' | 'publishing' | 'published' | 'failed';
export type ComplianceImportRowOutcome =
  | 'matched'
  | 'filed'
  | 'already_filed'
  | 'conflict'
  | 'unmapped'
  | 'ignored'
  | 'before_start'
  | 'history'
  | 'invalid_date'
  | 'duplicate'
  | 'error';
export type ComplianceImportAliasTarget = 'obligation' | 'activity' | 'ignore';

export type EvidenceFileKind = 'challan' | 'acknowledgement' | 'return' | 'working' | 'other';
export type EvidenceFileOutcome =
  | 'proposed'
  | 'attached'
  | 'filed_date_set'
  | 'conflict'
  | 'skipped'
  | 'unmapped'
  | 'too_large'
  | 'to_vault'
  | 'to_registers'
  | 'held'
  | 'error';

export const engagementOnboarding = pgTable('engagement_onboarding', {
  engagementId: uuid('engagement_id')
    .primaryKey()
    .references(() => base.engagements.id, { onDelete: 'cascade' }),
  startPhase: text('start_phase').$type<OnboardingStartPhase>().notNull(),
  status: text('status').$type<OnboardingStatus>().notNull().default('in_progress'),
  /** Status of each onboarding step, keyed by step: `{ [key]: { status, at?, by?, note? } }`. */
  steps: jsonb('steps').$type<OnboardingSteps>().notNull().default({}),
  /** The SharePoint folder the evidence crawl reads (for WebPT, "Statutory Payments & Filings"). Graph ids. */
  evidenceRootDriveId: text('evidence_root_drive_id'),
  evidenceRootItemId: text('evidence_root_item_id'),
  evidenceRootPath: text('evidence_root_path'),
  createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  liveAt: timestamp('live_at', { withTimezone: true }),
});

export const engagementObligations = pgTable(
  'engagement_obligations',
  {
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    /**
     * A `compliance_obligations.id` slug for `kind` compliance, a registration step id for
     * `registration`, a service key for `service`, a post-incorporation step id for `step`. No foreign key; see the file header.
     */
    obligationId: text('obligation_id').notNull(),
    kind: text('kind').$type<EngagementScopeKind>().notNull().default('compliance'),
    mode: text('mode').$type<EngagementObligationMode>().notNull(),
    /** Per-project settings for the obligation, such as a PT state or a quarterly choice. */
    params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
    source: text('source').$type<EngagementObligationSource>().notNull(),
    note: text('note'),
    updatedBy: uuid('updated_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    updatedAt: updatedAt(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.engagementId, t.obligationId] }),
  }),
);

export const complianceImports = pgTable(
  'compliance_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ComplianceImportKind>().notNull(),
    fileName: text('file_name'),
    fileSha256: text('file_sha256'),
    /** The SharePoint file or folder the import read, when it came from SharePoint. */
    sourceDriveId: text('source_drive_id'),
    sourceItemId: text('source_item_id'),
    status: text('status').$type<ComplianceImportStatus>().notNull().default('preview'),
    /** Counts per outcome and any other totals the preview shows. */
    summary: jsonb('summary').$type<Record<string, unknown>>(),
    /** Rows for periods before this date are `before_start`. Copied from `engagements.compliance_start_on`. */
    trackFrom: date('track_from'),
    error: text('error'),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    publishedBy: uuid('published_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (t) => ({
    engagementIdx: index('compliance_imports_engagement_idx').on(t.engagementId, t.createdAt),
  }),
);

export const complianceImportRows = pgTable(
  'compliance_import_rows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importId: uuid('import_id')
      .notNull()
      .references(() => complianceImports.id, { onDelete: 'cascade' }),
    sheet: text('sheet'),
    /** The sheet's 0-based position in the workbook. Repeats of one filing are ordered by it. */
    sheetIndex: integer('sheet_index'),
    /** The month the sheet's work is for, "2026-04", from the sheet name or its title. */
    period: text('period'),
    rowNumber: integer('row_number'),
    act: text('act'),
    form: text('form'),
    /** The heading row the row sits under, such as "Labour Registers". Aliases read it. */
    section: text('section'),
    /** The row is hidden in Excel (usually a carried-over filing). */
    hidden: boolean('hidden').notNull().default(false),
    /** The cell text as the tracker had it, kept beside the parsed date so a bad date can be shown. */
    dueRaw: text('due_raw'),
    dueOn: date('due_on'),
    /** Why the due date cell could not be read, when it is not empty and not a date. */
    dueError: text('due_error'),
    filedRaw: text('filed_raw'),
    filedOn: date('filed_on'),
    filedError: text('filed_error'),
    /**
     * The date a publish sets: the row's own filed date, or for the row that stands for a collapsed
     * block (the labour registers) the block's date. Null when the filing stays open.
     */
    publishFiledOn: date('publish_filed_on'),
    remarks: text('remarks'),
    obligationId: text('obligation_id'),
    activityKey: text('activity_key'),
    periodKey: text('period_key'),
    /** The alias rule that mapped the row ("gst-gstr-3b" or "firm: gstr3b|*"), for the preview. */
    aliasRule: text('alias_rule'),
    instanceId: uuid('instance_id').references(() => base.complianceInstances.id, { onDelete: 'set null' }),
    outcome: text('outcome').$type<ComplianceImportRowOutcome>(),
    message: text('message'),
  },
  (t) => ({
    importIdx: index('compliance_import_rows_import_idx').on(t.importId),
  }),
);

export const complianceImportAliases = pgTable(
  'compliance_import_aliases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** The normalised act and form text of a tracker row. */
    actKey: text('act_key').notNull(),
    formKey: text('form_key').notNull(),
    target: text('target').$type<ComplianceImportAliasTarget>().notNull(),
    obligationId: text('obligation_id'),
    activityKey: text('activity_key'),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => ({
    actFormIdx: uniqueIndex('compliance_import_aliases_act_form_idx').on(t.actKey, t.formKey),
  }),
);

export const complianceEvidenceFiles = pgTable(
  'compliance_evidence_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    importId: uuid('import_id').references(() => complianceImports.id, { onDelete: 'set null' }),
    driveId: text('drive_id'),
    itemId: text('item_id').notNull(),
    path: text('path'),
    name: text('name'),
    size: bigint('size', { mode: 'number' }),
    lastModified: timestamp('last_modified', { withTimezone: true }),
    cTag: text('c_tag'),
    /** The proof folder family the file sits under, such as "TDS" or "GST". */
    family: text('family'),
    obligationId: text('obligation_id'),
    periodKey: text('period_key'),
    kind: text('kind').$type<EvidenceFileKind>(),
    /** What was read from the file: an ARN, a challan number, an amount, a filed date. */
    extracted: jsonb('extracted').$type<Record<string, unknown>>(),
    instanceId: uuid('instance_id').references(() => base.complianceInstances.id, { onDelete: 'set null' }),
    outcome: text('outcome').$type<EvidenceFileOutcome>(),
    message: text('message'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    itemIdx: uniqueIndex('compliance_evidence_files_item_idx').on(t.engagementId, t.itemId),
    importIdx: index('compliance_evidence_files_import_idx').on(t.importId),
  }),
);

export type EngagementOnboardingRow = typeof engagementOnboarding.$inferSelect;
export type EngagementObligationRow = typeof engagementObligations.$inferSelect;
export type ComplianceImportRecord = typeof complianceImports.$inferSelect;
export type ComplianceImportRowRecord = typeof complianceImportRows.$inferSelect;
export type ComplianceImportAliasRow = typeof complianceImportAliases.$inferSelect;
export type ComplianceEvidenceFileRow = typeof complianceEvidenceFiles.$inferSelect;

/** Where a "filed before go-live" row came from. */
export type ComplianceHistorySource = 'manual' | 'tracker';

/**
 * Filings done before the project's go-live month (`engagements.compliance_start_on`), migration
 * 0089. The live calendar starts at the go-live month, so older work has no `compliance_instances`
 * row. It is kept here as history: no workflow, no reminder, no agent run reads this table.
 * One row per filing and period (`period_key`, the key of `src/lib/compliance/period-key.ts`).
 */
export const complianceHistory = pgTable(
  'compliance_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    /** A `compliance_obligations.id` slug. No foreign key; see the file header. */
    obligationId: text('obligation_id').notNull(),
    /** `obligation|m|YYYY-MM`, `obligation|p|YYYY-MM-DD` or `obligation|fy|YYYY-YY`. */
    periodKey: text('period_key').notNull(),
    /** "Mar 2026", "Q4 2025-26" or "FY 2025-26". */
    periodLabel: text('period_label').notNull(),
    periodStart: date('period_start', { mode: 'string' }),
    periodEnd: date('period_end', { mode: 'string' }),
    filedOn: date('filed_on', { mode: 'string' }),
    /** The ARN, SRN, acknowledgement or challan number. */
    reference: text('reference'),
    /** A link to the proof, such as the SharePoint file. */
    proofUrl: text('proof_url'),
    note: text('note'),
    source: text('source').$type<ComplianceHistorySource>().notNull(),
    importId: uuid('import_id').references(() => complianceImports.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => ({
    periodIdx: uniqueIndex('compliance_history_engagement_period_idx').on(t.engagementId, t.periodKey),
  }),
);
export type ComplianceHistoryRow = typeof complianceHistory.$inferSelect;
