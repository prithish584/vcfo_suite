/**
 * Three demo MIS books for showing how the MIS works (owner, 3 Dec 2026). The same code runs behind
 * the MIS page's "Load demo books" button (firm-wide admins); this script is for a terminal.
 *
 *   npm run db:seed                                                                        # the @vcfo.local logins, once
 *   node --conditions=react-server --import tsx scripts/seed-mis-demo-books.ts            # create
 *   node --conditions=react-server --import tsx scripts/seed-mis-demo-books.ts --remove   # delete all three
 *
 * Creates "Demo Northwind Advisory", "Demo Bluewave Technologies" and "Demo Crestline Logistics"
 * (src/lib/mis/demo-books.ts, src/db/repositories/mis/demo-books.ts). The figures are invented. Real
 * books are never read or changed, and `--remove` deletes only these three books by name.
 *
 * The books are created by DEMO_ADMIN_EMAIL (default admin@vcfo.local), managed by DEMO_MANAGER_EMAIL
 * (default manager@vcfo.local), and DEMO_LEAD_EMAIL (default intern@vcfo.local) is put on the MIS team.
 */
import './load-env';

import { eq } from 'drizzle-orm';
import { db } from '../src/db/client';
import { profiles } from '../src/db/schema';
import type { AuthContext } from '../src/auth/guards';
import { loadDemoBook, removeDemoBooks, systemAddMisTeamByEmail } from '../src/db/repositories/mis';
import { DEMO_BOOKS } from '../src/lib/mis/demo-books';

const ADMIN_EMAIL = process.env.DEMO_ADMIN_EMAIL ?? 'admin@vcfo.local';
const MANAGER_EMAIL = process.env.DEMO_MANAGER_EMAIL ?? 'manager@vcfo.local';
const LEAD_EMAIL = process.env.DEMO_LEAD_EMAIL ?? 'intern@vcfo.local';

async function staffCtx(email: string): Promise<AuthContext> {
  const [p] = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
  if (!p) throw new Error(`${email} is missing. Run npm run db:seed first, or set DEMO_ADMIN_EMAIL / DEMO_MANAGER_EMAIL.`);
  return { userId: p.id, email: p.email, name: p.name ?? email, role: p.role as AuthContext['role'] };
}

async function main() {
  const admin = await staffCtx(ADMIN_EMAIL);
  if (process.argv.includes('--remove')) {
    const { removed } = await removeDemoBooks(admin);
    console.log(removed.length ? `Removed ${removed.join(', ')}.` : 'No demo books to remove.');
    process.exit();
  }
  const manager = await staffCtx(MANAGER_EMAIL);
  for (const [i, cfg] of DEMO_BOOKS.entries()) {
    const started = Date.now();
    const r = await loadDemoBook(admin, i, { managerUserId: manager.userId });
    console.log(`${cfg.orgName}: ${r.status === 'created' ? `created in ${Math.round((Date.now() - started) / 1000)}s` : 'already exists, left as it is'}`);
  }
  const member = await systemAddMisTeamByEmail(LEAD_EMAIL).catch(() => null);
  console.log(member ? `${member.email} (${member.role}) is on the MIS team.` : `${LEAD_EMAIL} was not added to the MIS team.`);
  process.exit();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
