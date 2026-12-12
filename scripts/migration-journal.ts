/**
 * The repository's migration journal against what a database holds. Shared by
 * `npm run db:migration-status` (read-only report), `npm run db:migrate-demo` and the deploy's
 * migration step (`scripts/deploy-migrate.ts`).
 *
 * A database counts a migration as applied when `drizzle.__drizzle_migrations` holds a row whose
 * `created_at` is the journal entry's `when`, the same record drizzle-kit and the drizzle-orm
 * migrator write.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { poolConfig } from '../src/db/client';

export interface JournalEntry {
  tag: string;
  when: number;
}

export interface MigrationState {
  applied: number;
  done: JournalEntry[];
  pending: JournalEntry[];
  /**
   * Pending entries whose `when` is not newer than the newest applied one. The drizzle migrator
   * only applies entries newer than the last applied, so it would skip these without an error.
   */
  outOfOrder: JournalEntry[];
}

const MIGRATIONS_FOLDER = path.resolve(process.cwd(), 'src/db/migrations');

/** Postgres error codes that mean "nothing applied yet": no such database, schema or table. */
const NOTHING_APPLIED_CODES = new Set(['3D000', '3F000', '42P01']);

export function readJournal(): JournalEntry[] {
  return JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, 'meta/_journal.json'), 'utf8')).entries;
}

/** A one-connection pool with the app's settings (a rotating RDS password is read per connection). */
function onePool(database?: string): Pool {
  return new Pool({ ...poolConfig(database), max: 1 });
}

/**
 * Which journal entries the database holds and which it still needs. A missing database or a
 * database never migrated reports every entry as pending; any other error is thrown, so a
 * connection problem is never mistaken for "up to date" or "needs everything".
 */
export async function readMigrationState(database?: string): Promise<MigrationState> {
  const journal = readJournal();
  const pool = onePool(database);
  try {
    const { rows } = await pool.query<{ created_at: string }>('SELECT created_at::text FROM drizzle.__drizzle_migrations');
    const applied = new Set(rows.map((r) => Number(r.created_at)));
    const newest = Math.max(0, ...applied);
    const pending = journal.filter((e) => !applied.has(e.when));
    return {
      applied: rows.length,
      done: journal.filter((e) => applied.has(e.when)),
      pending,
      outOfOrder: pending.filter((e) => e.when <= newest),
    };
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code && NOTHING_APPLIED_CODES.has(code)) return { applied: 0, done: [], pending: journal, outOfOrder: [] };
    throw error;
  } finally {
    await pool.end();
  }
}

/** Apply every migration in src/db/migrations that the database does not hold yet. */
export async function applyMigrations(database?: string): Promise<number> {
  const pool = onePool(database);
  try {
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
    const { rows } = await pool.query<{ n: string }>('SELECT count(*)::text AS n FROM drizzle.__drizzle_migrations');
    return Number(rows[0]?.n ?? 0);
  } finally {
    await pool.end();
  }
}
