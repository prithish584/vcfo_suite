/**
 * Read-only: which migrations each database holds, against the repository's journal. It prints,
 * for the main database and the demo database (DEMO_DB_NAME), how many migrations are applied, the
 * last one applied and the ones still to apply. It changes nothing.
 *
 *   npm run db:migration-status            # local (.env.local)
 *   npm run db:migration-status:prod       # production, through the SSM tunnel (scripts/demo-prod.mjs)
 */
import './load-env';

import { demoDbName } from '../src/db/demo-scope';
import { readJournal, readMigrationState } from './migration-journal';

async function status(label: string, database?: string): Promise<boolean> {
  try {
    const { applied, done, pending } = await readMigrationState(database);
    console.log(`${label}: ${applied} applied; last ${done.at(-1)?.tag ?? 'none'}.`);
    console.log(pending.length ? `  To apply: ${pending.map((e) => e.tag).join(', ')}` : '  Up to date with this checkout.');
    return pending.length === 0;
  } catch (error) {
    console.log(`${label}: cannot read (${error instanceof Error ? error.message : String(error)}).`);
    return false;
  }
}

async function main() {
  console.log(`This checkout's last migration: ${readJournal().at(-1)?.tag}.`);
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
