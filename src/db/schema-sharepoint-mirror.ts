/**
 * SHAREPOINT UPLOAD MIRROR (Dec 2026, docs/context/notes/sharepoint.md "Upload mirror"). Every client
 * document uploaded into the app is copied into the client's own SharePoint folder by a job. This
 * table is the job's outbox: one row for each S3 object, with where it went or why it did not.
 *
 *  - queued       — waiting for the job (or for its next try after a failure).
 *  - done         — saved in SharePoint; `item_id` and `web_url` name the file.
 *  - needs_folder — the project has no client folder, or more than one folder matched its name.
 *  - failed       — the job gave up after its tries; a person can press Retry.
 *  - skipped      — nothing to copy (the file is gone, empty or too large).
 *
 * Deleting a file in the app never deletes its SharePoint copy (decision D3).
 *
 * Circular import note: this file is evaluated BEFORE schema.ts's body, so `engagements` may only be
 * touched lazily, inside `.references(() => ...)` callbacks.
 */
import { date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import * as base from './schema';

export type SharepointMirrorStatus = 'queued' | 'done' | 'needs_folder' | 'failed' | 'skipped';

/** Extra routing facts a caller can pass, such as the filing form ("GSTR-3B") or the vault category. */
export type SharepointMirrorDetail = { form?: string; category?: string; duplicateOf?: string };

export const sharepointMirrors = pgTable(
  'sharepoint_mirrors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    /** Which kind of upload this is; src/data/sharepoint-upload-map.ts says where each kind goes. */
    area: text('area').notNull(),
    /** The bucket-qualified key the app stored the file under (as passed to putObject). */
    s3Key: text('s3_key').notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type'),
    sizeBytes: integer('size_bytes'),
    sha256: text('sha256'),
    /** A sub-folder name under the topic folder, such as a filing, a task or a meeting date. */
    label: text('label'),
    /** The date that picks the financial year and month folders; the upload date when unset. */
    periodDate: date('period_date'),
    detail: jsonb('detail').$type<SharepointMirrorDetail>(),
    status: text('status').$type<SharepointMirrorStatus>().notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    /** When a queued row that failed before may be tried again. */
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    /** The path under the client folder, set when the job picks it. */
    targetPath: text('target_path'),
    driveId: text('drive_id'),
    itemId: text('item_id'),
    webUrl: text('web_url'),
    /** A short reason a person can read, for needs_folder, failed and skipped rows. */
    error: text('error'),
    queuedBy: uuid('queued_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    doneAt: timestamp('done_at', { withTimezone: true }),
  },
  (t) => ({
    uniqueObject: uniqueIndex('sharepoint_mirrors_object').on(t.engagementId, t.s3Key),
    byStatus: index('sharepoint_mirrors_status').on(t.status, t.nextAttemptAt),
    bySha: index('sharepoint_mirrors_sha').on(t.engagementId, t.sha256),
  }),
);
