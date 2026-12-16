/**
 * BRANCHES (Dec 2026). Re-exported from `src/db/schema.ts` so drizzle-kit and the repositories
 * see one schema. Additive: the only change to an existing table is `compliance_instances.branch_key`,
 * which is in `schema.ts`.
 *
 * Circular import note, as in `schema-labour-registers.ts`: this file is evaluated before the body
 * of `schema.ts`, so `engagements` may only be touched lazily, inside a `.references()` callback.
 *
 * Tables:
 *  - engagement_branches     — the places a client works from. Each branch sits in one state.
 *                              The head office is the address the company already has.
 *  - branch_scope            — the Scope tab for a state or a branch: which state-wise filings it
 *                              carries. `scope_key` is `st:XX` for a state or `br:<branch id>`.
 *  - branch_registrations    — the registrations held for a state or a branch (GSTIN, PT, S&E).
 *
 * Why a separate scope table: `engagement_obligations` is keyed by (engagement, obligation), the
 * company's own profile. Adding a scope column to its key would change every read of the profile,
 * so the per-state and per-branch rows live here and the generator reads both.
 */
import { boolean, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import * as base from './schema';

/** One place a client works from. */
export const engagementBranches = pgTable(
  'engagement_branches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** office | factory | warehouse | shop | site | other */
    kind: text('kind').notNull().default('office'),
    /** ISO 3166-2:IN subdivision code without the prefix: TG, KA, MH. */
    stateCode: text('state_code').notNull(),
    city: text('city'),
    address: text('address'),
    openedOn: date('opened_on'),
    /** Set when the branch closes. A closed branch keeps its history and generates nothing new. */
    closedOn: date('closed_on'),
    staffCount: integer('staff_count'),
    contractStaffCount: integer('contract_staff_count'),
    isHeadOffice: boolean('is_head_office').notNull().default(false),
    /** The GSTIN this branch files under: its own state's GSTIN, or an additional place on one. */
    gstin: text('gstin'),
    notes: text('notes'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byEngagement: index('engagement_branches_engagement_idx').on(t.engagementId),
    uniqueName: uniqueIndex('engagement_branches_name_idx').on(t.engagementId, t.name),
    // One head office per client.
    oneHeadOffice: uniqueIndex('engagement_branches_head_office_idx')
      .on(t.engagementId)
      .where(sql`${t.isHeadOffice}`),
  }),
);

/** One state's or one branch's choice for one state-wise filing. */
export const branchScope = pgTable(
  'branch_scope',
  {
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    /** `st:XX` for a state, `br:<branch id>` for a branch. */
    scopeKey: text('scope_key').notNull(),
    obligationId: text('obligation_id').notNull(),
    /** include | exclude, as in `engagement_obligations`. */
    mode: text('mode').notNull(),
    params: jsonb('params'),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.engagementId, t.scopeKey, t.obligationId] }),
  }),
);

/** A registration held for a state or a branch. */
export const branchRegistrations = pgTable(
  'branch_registrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    scopeKey: text('scope_key').notNull(),
    /** gst | pt | lwf | se | trade | posh | clra | esi_sub | labour_registers */
    item: text('item').notNull(),
    number: text('number'),
    registeredOn: date('registered_on'),
    /** held | applied | needed | not_needed */
    status: text('status').notNull().default('needed'),
    note: text('note'),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    uniqueItem: uniqueIndex('branch_registrations_item_idx').on(t.engagementId, t.scopeKey, t.item),
  }),
);
