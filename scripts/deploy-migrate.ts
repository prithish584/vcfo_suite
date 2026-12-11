/**
 * The migration step of every production deploy. `.github/workflows/deploy.yml` runs it after the
 * new image is built and before that image is released, through the SSM tunnel that
 * `scripts/demo-prod.mjs --deploy-migrate` opens (by hand: `npm run db:deploy-migrate:prod`).
 *
 *   1. It lists the migrations the main and the demo database do not hold yet.
 *   2. When both are up to date (most deploys) it stops there and changes nothing.
 *   3. Otherwise it takes a manual RDS snapshot and waits until it is available, so a bad
 *      migration can be undone by restoring it.
 *   4. It applies the migrations to the main database, then to the demo database (created first
 *      if it is missing).
 *   5. It checks that both databases now hold every migration in this checkout.
 *
 * A failure at any step exits non-zero, and the deploy then stops before the new code goes live.
 * A pending migration older than the newest applied one (drizzle would skip it) fails before the
 * snapshot, with nothing changed.
 * `--check` prints the list and changes nothing. Without DB_INSTANCE_ID (a local run against
 * DATABASE_URL) there is no snapshot.
 */
import './load-env';

import { execFileSync } from 'node:child_process';
import { demoDbName } from '../src/db/demo-scope';
import { ensureDemoDatabase } from './demo-db';
import { applyMigrations, readMigrationState, type JournalEntry, type MigrationState } from './migration-journal';

interface Target {
  label: string;
  /** Undefined for the main database. */
  database?: string;
}

function targets(): Target[] {
  const demo = demoDbName();
  const main: Target = { label: `Main database (${process.env.DB_NAME ?? 'DATABASE_URL'})` };
  return demo ? [main, { label: `Demo database (${demo})`, database: demo }] : [main];
}

async function statesFor(list: Target[]): Promise<MigrationState[]> {
  const result: MigrationState[] = [];
  for (const target of list) result.push(await readMigrationState(target.database));
  return result;
}

const tags = (entries: JournalEntry[]) => entries.map((e) => e.tag).join(', ');

/** RDS snapshot names: letters, digits and single hyphens, starting with a letter. */
function snapshotId(instanceId: string, sha: string, at: Date): string {
  const stamp = at.toISOString().slice(0, 19).replace(/[-:T]/g, '');
  const commit = (sha.replace(/[^a-zA-Z0-9]/g, '').slice(0, 7) || 'manual').toLowerCase();
  return `${instanceId}-before-deploy-${commit}-${stamp}`;
}

function takeSnapshot(instanceId: string): string {
  const region = process.env.AWS_REGION ?? 'ap-south-1';
  const id = snapshotId(instanceId, process.env.DEPLOY_SHA ?? '', new Date());
  console.log(`Taking RDS snapshot ${id} before any migration…`);
  const awsArgs = (args: string[]) => [...args, '--region', region];
  execFileSync('aws', awsArgs(['rds', 'create-db-snapshot', '--db-instance-identifier', instanceId, '--db-snapshot-identifier', id, '--output', 'text', '--query', 'DBSnapshot.Status']), { stdio: 'inherit' });
  execFileSync('aws', awsArgs(['rds', 'wait', 'db-snapshot-available', '--db-snapshot-identifier', id]), { stdio: 'inherit' });
  console.log(`Snapshot ${id} is available.\n`);
  return id;
}

/** Set once the snapshot exists, so a later failure names the restore point. */
let restorePoint: string | null = null;

async function main(): Promise<void> {
  const list = targets();
  const states = await statesFor(list);
  const before = states.map((s) => s.pending);
  list.forEach((t, i) => console.log(`${t.label}: ${before[i].length ? `to apply ${tags(before[i])}` : 'up to date'}.`));

  const skipped = list.flatMap((t, i) => (states[i].outOfOrder.length ? [`${t.label}: ${tags(states[i].outOfOrder)}`] : []));
  if (skipped.length) {
    throw new Error(
      `A pending migration is older than the newest one applied, so drizzle would skip it (${skipped.join('; ')}). ` +
        'Delete it, run npm run db:generate on top of main, and merge again. Nothing was changed.',
    );
  }

  if (before.every((p) => p.length === 0)) {
    console.log('No migrations to apply.');
    return;
  }
  if (process.argv.includes('--check')) {
    console.log('--check: nothing changed.');
    return;
  }

  const instanceId = process.env.DB_INSTANCE_ID?.trim();
  if (instanceId) restorePoint = takeSnapshot(instanceId);
  else console.log('No DB_INSTANCE_ID (a local run): no snapshot.');

  for (const [i, target] of list.entries()) {
    if (before[i].length === 0) continue;
    if (target.database) await ensureDemoDatabase();
    console.log(`Applying ${before[i].length} migration(s) to ${target.label}…`);
    const total = await applyMigrations(target.database);
    console.log(`  It now holds ${total} migrations.`);
  }

  const after = (await statesFor(list)).map((s) => s.pending);
  const left = list.flatMap((t, i) => (after[i].length ? [`${t.label}: ${tags(after[i])}`] : []));
  if (left.length) throw new Error(`Migrations still missing after the run. ${left.join('; ')}`);
  console.log('Every database holds every migration in this checkout.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    if (restorePoint) console.error(`To undo, restore the RDS snapshot ${restorePoint}.`);
    process.exit(1);
  });
