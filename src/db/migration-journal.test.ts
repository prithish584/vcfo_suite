import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The deploy applies migrations with the drizzle migrator (scripts/deploy-migrate.ts), which only
 * applies journal entries newer than the newest one a database holds. A migration generated on an
 * old branch and merged later would carry an older `when` and be skipped in production, so the
 * journal must stay in strict time order. Fix a failure here by deleting the late migration and
 * running `npm run db:generate` again on top of main.
 */
interface JournalEntry {
  idx: number;
  tag: string;
  when: number;
}

const folder = path.resolve(process.cwd(), 'src/db/migrations');
const entries: JournalEntry[] = JSON.parse(readFileSync(path.join(folder, 'meta/_journal.json'), 'utf8')).entries;

describe('migration journal', () => {
  it('numbers its entries 0, 1, 2, … with no gaps', () => {
    expect(entries.map((e) => e.idx)).toEqual(entries.map((_, i) => i));
  });

  it('keeps every entry newer than the one before, so the deploy never skips one', () => {
    const late = entries.filter((e, i) => i > 0 && e.when <= entries[i - 1].when).map((e) => e.tag);
    expect(late).toEqual([]);
  });

  it('has a SQL file for every entry', () => {
    const missing = entries.filter((e) => !existsSync(path.join(folder, `${e.tag}.sql`))).map((e) => e.tag);
    expect(missing).toEqual([]);
  });
});
