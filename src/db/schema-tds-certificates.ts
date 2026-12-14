/**
 * TDS certificate sharing (owner, 14 Dec 2026). Re-exported from src/db/schema.ts so drizzle-kit
 * and the repositories see one schema.
 *
 * The certificates themselves are the filing's proof files of kind `certificate`
 * (`compliance_instance_proofs`) on a Form 16 or Form 16A filing: uploaded on the filing, or copied
 * from the client's SharePoint folder by the evidence step. These tables only say who gets each
 * one and what happened to each email.
 *
 *  - tds_certificate_recipients — one row per PAN per project: the person or business a
 *                                 certificate is for (an employee for Form 16, a deductee for
 *                                 Form 16A, or the client itself), with the email it goes to and
 *                                 whether it is shared automatically. A certificate is matched to
 *                                 a recipient only by the PAN in its file name; it is never
 *                                 guessed.
 *  - tds_certificate_shares     — one row per email of one certificate: an automatic send (a
 *                                 manager pressed Send all) or a manual share (staff asked, a
 *                                 manager approves or rejects). The partial unique index keeps one
 *                                 live row per certificate and address, so a certificate never goes
 *                                 twice to the same address and never waits twice.
 *
 * Circular import note: this file is evaluated BEFORE schema.ts's body, so `profiles`,
 * `engagements` and the other base tables may only be touched lazily, inside
 * `.references(() => base.x.id)` callbacks.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import * as base from './schema';

/** Who a certificate is for. */
export type TdsRecipientKind = 'client' | 'employee' | 'vendor';

/** Where one email of one certificate stands. */
export type TdsShareStatus = 'awaiting' | 'sending' | 'sent' | 'failed' | 'rejected';

/** How the share started: a manager's Send all (auto) or a staff request that needs approval (manual). */
export type TdsShareMode = 'auto' | 'manual';

export const tdsCertificateRecipients = pgTable(
  'tds_certificate_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    /** Upper case, ten characters (AAAAA9999A). */
    pan: text('pan').notNull(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    kind: text('kind').$type<TdsRecipientKind>().notNull().default('vendor'),
    /** On: the certificate is in the Send all list. Off: it goes only by a manual share. */
    autoShare: boolean('auto_share').notNull().default(true),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    panIdx: uniqueIndex('tds_certificate_recipients_pan_idx').on(t.engagementId, t.pan),
  }),
);

export const tdsCertificateShares = pgTable(
  'tds_certificate_shares',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => base.complianceInstances.id, { onDelete: 'cascade' }),
    proofId: uuid('proof_id')
      .notNull()
      .references(() => base.complianceInstanceProofs.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id').references(() => tdsCertificateRecipients.id, { onDelete: 'set null' }),
    /** The recipient's name and address when the share started, so a later edit never changes where it goes. */
    recipientName: text('recipient_name').notNull(),
    toEmail: text('to_email').notNull(),
    pan: text('pan'),
    mode: text('mode').$type<TdsShareMode>().notNull(),
    status: text('status').$type<TdsShareStatus>().notNull(),
    requestedBy: uuid('requested_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    /** The manager who pressed Approve, Reject or Send all: the email goes from their Outlook. */
    decidedBy: uuid('decided_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    note: text('note'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    /** A short reason code when it failed (outlook_not_connected, client_messages_off, ...). */
    error: text('error'),
  },
  (t) => ({
    instanceIdx: index('tds_certificate_shares_instance_idx').on(t.instanceId),
    liveIdx: uniqueIndex('tds_certificate_shares_live_idx')
      .on(t.proofId, t.toEmail)
      .where(sql`${t.status} IN ('awaiting', 'sending', 'sent')`),
  }),
);
