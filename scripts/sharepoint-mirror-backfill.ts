/**
 * Read-only report for the SharePoint upload mirror (plan decision D6: backfill is a dry run).
 * It counts, per project, the files uploaded before the mirror existed that are not yet copied
 * to SharePoint, and says whether the project has a linked client folder. It writes nothing,
 * queues nothing and never calls SharePoint.
 *
 *   npm run sharepoint:backfill-report
 *   npm run sharepoint:backfill-report -- --json
 *
 * The counts are a guide. A real backfill, if the owner wants one, is a separate decision.
 */
import './load-env';

import { Pool } from 'pg';
import { poolConfig } from '../src/db/client';

/** One source of uploads that the mirror copies, with the SQL that finds the old rows. */
const SOURCES: { area: string; sql: string }[] = [
  {
    area: 'vault and checklist files',
    sql: `select d.engagement_id as id, count(*)::int as n from documents d
          where d.deleted_at is null and d.engagement_id is not null
            and not exists (select 1 from sharepoint_mirrors m where m.engagement_id = d.engagement_id and m.s3_key = d.object_key)
          group by d.engagement_id`,
  },
  {
    area: 'request uploads',
    sql: `select f.engagement_id as id, count(*)::int as n from document_request_files f
          where f.engagement_id is not null
            and not exists (select 1 from sharepoint_mirrors m where m.engagement_id = f.engagement_id and m.s3_key = f.object_key)
          group by f.engagement_id`,
  },
  {
    area: 'filing proofs',
    sql: `select p.engagement_id as id, count(*)::int as n from compliance_instance_proofs p
          where p.sharepoint_item_id is null
            and not exists (select 1 from sharepoint_mirrors m where m.engagement_id = p.engagement_id and m.s3_key like '%' || p.storage_path)
          group by p.engagement_id`,
  },
  {
    area: 'compliance task files',
    sql: `select a.engagement_id as id, count(*)::int as n from compliance_task_attachments a
          where not exists (select 1 from sharepoint_mirrors m where m.engagement_id = a.engagement_id and m.s3_key like '%' || a.storage_path)
          group by a.engagement_id`,
  },
  {
    area: 'MCA filing PDFs',
    sql: `select a.engagement_id as id, count(*)::int as n from assist_filing_documents a
          where not exists (select 1 from sharepoint_mirrors m where m.engagement_id = a.engagement_id and m.s3_key = a.storage_key)
          group by a.engagement_id`,
  },
];

function table(headers: string[], rows: (string | number)[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length)));
  const line = (r: (string | number)[]) => r.map((c, i) => String(c).padEnd(widths[i])).join('  ');
  return [line(headers), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

async function main() {
  const json = process.argv.includes('--json');
  const pool = new Pool({ ...poolConfig(), max: 1 });
  try {
    const projects = await pool.query<{ id: string; name: string; folder: string | null }>(
      `select e.id, e.company_name as name, e.sharepoint_folder_name as folder
         from engagements e
        where e.is_demo = false`,
    );
    const byProject = new Map<string, { name: string; folder: string | null; counts: Record<string, number> }>();
    for (const p of projects.rows) byProject.set(p.id, { name: p.name, folder: p.folder, counts: {} });

    const missing: string[] = [];
    for (const source of SOURCES) {
      try {
        const res = await pool.query<{ id: string; n: number }>(source.sql);
        for (const r of res.rows) {
          const project = byProject.get(r.id);
          if (project) project.counts[source.area] = r.n;
        }
      } catch (error) {
        missing.push(`${source.area}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const rows = [...byProject.values()]
      .map((p) => ({ ...p, total: Object.values(p.counts).reduce((a, b) => a + b, 0) }))
      .filter((p) => p.total > 0)
      .sort((a, b) => b.total - a.total);

    if (json) {
      console.log(JSON.stringify({ projects: rows, skipped: missing }, null, 2));
      return;
    }
    const areas = SOURCES.map((s) => s.area);
    console.log('SharePoint upload mirror: files not yet copied (dry run, nothing written).\n');
    console.log(
      table(
        ['Project', 'Client folder', ...areas, 'Total'],
        rows.map((p) => [p.name, p.folder ?? 'not linked', ...areas.map((a) => p.counts[a] ?? 0), p.total]),
      ),
    );
    const total = rows.reduce((a, p) => a + p.total, 0);
    const unlinked = rows.filter((p) => !p.folder).length;
    console.log(`\n${total} files in ${rows.length} projects. ${unlinked} of those projects have no linked folder yet.`);
    if (missing.length) console.log(`\nCould not read: ${missing.join('; ')}`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
