/**
 * Access roles (docs/specs/access-control/PLAN.md). Re-exported from src/db/schema.ts.
 *
 *  - access_roles — a named set of module keys (`mis.view`, `receivables.edit`, ...) from
 *                   src/lib/access/catalog.ts. Three rows are system roles (`system_key` is
 *                   `admin`, `manager` or `intern`): they are the defaults for each level, their
 *                   boxes can be changed, but they cannot be renamed or deleted. Every other row is
 *                   a custom role an admin made ("MIS viewer").
 *
 * A person's own extra and removed boxes live on `profiles` (`access_role_id`, `access_added`,
 * `access_removed`). Firm admins and the super admin write here; everyone else only reads their
 * own keys through the guard.
 */
import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

export const accessRoles = pgTable(
  'access_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description'),
    /** `admin`, `manager` or `intern` for the three system roles; null for a custom role. */
    systemKey: text('system_key'),
    /** Module keys from the access catalog. Unknown keys are ignored when read. */
    keys: text('keys').array().notNull().default([]),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('access_roles_name_key').on(t.name), uniqueIndex('access_roles_system_key_key').on(t.systemKey)],
);

/**
 * access_change_requests (roles plus, owner Q4): a firm admin's change to one person's access waits
 * here until the super admin approves it. `payload` is the whole wanted state (access role, exact
 * keys, client limit), so approving applies it as it was asked. `status` is `pending`, `approved`,
 * `rejected` or `replaced` (a newer request for the same person). The super admin's own changes
 * apply at once and never wait here.
 */
export const accessChangeRequests = pgTable(
  'access_change_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    targetUserId: uuid('target_user_id').notNull(),
    requestedBy: uuid('requested_by').notNull(),
    /** `set` for an edit, `clone` when copied from another person (`clone_from`). */
    kind: text('kind').notNull().default('set'),
    cloneFrom: uuid('clone_from'),
    payload: jsonb('payload').notNull(),
    status: text('status').notNull().default('pending'),
    decidedBy: uuid('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('access_change_requests_status_idx').on(t.status, t.createdAt), index('access_change_requests_target_idx').on(t.targetUserId)],
);
