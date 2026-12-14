/**
 * TDS certificate sharing (owner, 14 Dec 2026; docs/specs/tds-certificates/PLAN.md). Re-exported
 * from src/db/schema.ts so drizzle-kit and the repositories see one schema.
 *
 * The certificates come from the zip a person downloads from TRACES: uploaded in VCFO or pulled
 * from the client's SharePoint folder. Each PDF in it is matched to a recipient by the PAN in its
 * file name and emailed after a manager approves, like the other emails in the app.
 *
 *  - tds_certificate_recipients — one row per PAN per project: the deductee (employee, vendor) or
 *                                 the client, with the email a certificate goes to.
 *  - tds_certificate_uploads    — one row per zip read: which project, form and period it is for,
 *                                 where it came from, and whether it was applied or discarded. The
 *                                 zip's password is never stored.
 *  - tds_certificate_files      — one row per PDF taken out of a zip, kept in S3.
 *  - tds_certificate_shares     — one row per email of one certificate. It waits for a manager
 *                                 (`awaiting`), then is sent from the approver's Outlook. The partial
 *                                 unique index keeps one live row per certificate and address, so a
 *                                 certificate never goes twice to the same address.
 *
 * Circular import note: this file is evaluated BEFORE schema.ts's body, so `profiles`,
 * `engagements` and the other base tables may only be touched lazily, inside
 * `.references(() => base.x.id)` callbacks.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import * as base from './schema';

/** Who a certificate is for. */
export const TDS_RECIPIENT_KINDS = ['employee', 'vendor', 'client'] as const;
export type TdsRecipientKind = (typeof TDS_RECIPIENT_KINDS)[number];

/** Form 16 (salary, once a year) or Form 16A (other payments, each quarter). */
export const TDS_FORMS = ['16', '16A'] as const;
export type TdsForm = (typeof TDS_FORMS)[number];

export type TdsUploadSource = 'upload' | 'sharepoint';
export type TdsUploadStatus = 'staged' | 'applied' | 'discarded';
/** manual: Share on one certificate. bulk: "Ask approval for all ready". Both wait for a manager. */
export type TdsShareMode = 'manual' | 'bulk';
export type TdsShareStatus = 'awaiting' | 'sending' | 'sent' | 'failed' | 'rejected';

export const tdsCertificateRecipients = pgTable(
  'tds_certificate_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    pan: text('pan').notNull(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    kind: text('kind').$type<TdsRecipientKind>().notNull().default('vendor'),
    /** In "Ask approval for all ready". Off keeps a recipient to one-by-one Share. */
    autoShare: boolean('auto_share').notNull().default(true),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('tds_certificate_recipients_pan_uq').on(t.engagementId, t.pan)],
);

export const tdsCertificateUploads = pgTable(
  'tds_certificate_uploads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    form: text('form').$type<TdsForm>().notNull(),
    /** Financial year, `2026-27`. */
    fy: text('fy').notNull(),
    /** `Q1`..`Q4` for Form 16A; empty for Form 16. */
    quarter: text('quarter').notNull().default(''),
    fileName: text('file_name').notNull(),
    source: text('source').$type<TdsUploadSource>().notNull(),
    /** The SharePoint item it was pulled from, or the copy saved there. */
    sharepointItemId: text('sharepoint_item_id'),
    sharepointUrl: text('sharepoint_url'),
    /** Why the zip was not saved to SharePoint (off, reconnect, failed), when it was not. */
    sharepointNote: text('sharepoint_note'),
    status: text('status').$type<TdsUploadStatus>().notNull().default('staged'),
    pdfCount: integer('pdf_count').notNull().default(0),
    /** Files in the zip that are not PDFs, by name. */
    skipped: jsonb('skipped').$type<string[]>().notNull().default([]),
    uploadedBy: uuid('uploaded_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [index('tds_certificate_uploads_period_idx').on(t.engagementId, t.form, t.fy, t.quarter)],
);

export const tdsCertificateFiles = pgTable(
  'tds_certificate_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    uploadId: uuid('upload_id')
      .notNull()
      .references(() => tdsCertificateUploads.id, { onDelete: 'cascade' }),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    /** Path in the engagement-documents bucket. */
    storagePath: text('storage_path').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    /** A PAN typed by staff for a file whose name holds none or several; else the file name's PAN is used. */
    panOverride: text('pan_override'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('tds_certificate_files_upload_idx').on(t.uploadId)],
);

export const tdsCertificateShares = pgTable(
  'tds_certificate_shares',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => tdsCertificateFiles.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id').references(() => tdsCertificateRecipients.id, { onDelete: 'set null' }),
    /** The recipient as it was when asked, so the log reads the same after an edit. */
    recipientName: text('recipient_name').notNull(),
    toEmail: text('to_email').notNull(),
    pan: text('pan').notNull(),
    mode: text('mode').$type<TdsShareMode>().notNull(),
    status: text('status').$type<TdsShareStatus>().notNull().default('awaiting'),
    requestedBy: uuid('requested_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    /** The Outlook address it went from. */
    sentFrom: text('sent_from'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    error: text('error'),
  },
  (t) => [
    index('tds_certificate_shares_engagement_idx').on(t.engagementId, t.status),
    uniqueIndex('tds_certificate_shares_live_uq')
      .on(t.fileId, t.toEmail)
      .where(sql`status in ('awaiting', 'sending', 'sent')`),
  ],
);
