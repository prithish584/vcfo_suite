/**
 * Read-only: which migrations each database holds, against the repository's journal. It prints,
 * for the main database and the demo database (DEMO_DB_NAME), how many migrations are applied, the
 * last one applied and the ones still to apply. It changes nothing.
 *
 *   npm run db:migration-status            # local (.env.local)
 *   npm run db:migration-status:prod       # production, through the SSM tunnel (scripts/demo-prod.mjs)
 */
import './load-env';

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { poolConfig } from '../src/db/client';
import { demoDbName } from '../src/db/demo-scope';

interface JournalEntry {
  tag: string;
  when: number;
}

const journal: JournalEntry[] = JSON.parse(readFileSync(path.resolve(process.cwd(), 'src/db/migrations/meta/_journal.json'), 'utf8')).entries;

async function status(label: string, database?: string): Promise<boolean> {
  const pool = new Pool({ ...poolConfig(database), max: 1 });
  try {
    const { rows } = await pool.query<{ created_at: string }>('SELECT created_at::text FROM drizzle.__drizzle_migrations');
    const applied = new Set(rows.map((r) => Number(r.created_at)));
    const done = journal.filter((e) => applied.has(e.when));
    const pending = journal.filter((e) => !applied.has(e.when));
    console.log(`${label}: ${rows.length} applied; last ${done.at(-1)?.tag ?? 'none'}.`);
    console.log(pending.length ? `  To apply: ${pending.map((e) => e.tag).join(', ')}` : '  Up to date with this checkout.');
    return pending.length === 0;
  } catch (error) {
    console.log(`${label}: cannot read (${error instanceof Error ? error.message : String(error)}).`);
    return false;
  } finally {
    await pool.end();
  }
}

async function main() {
  console.log(`This checkout's last migration: ${journal.at(-1)?.tag}.`);
  const main = await status(`Main database (${process.env.DB_NAME ?? 'DATABASE_URL'})`);
  const demo = demoDbName();
  const demoOk = demo ? await status(`Demo database (${demo})`, demo) : true;
  if (!demo) console.log('Demo database: switched off (DEMO_DB_NAME is empty).');
  process.exit(main && demoOk ? 0 : 2);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
