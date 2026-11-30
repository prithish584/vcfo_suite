/**
 * MIS team from a shell (docs/context/notes/mis.md): staff who manage every MIS book whatever
 * their app role. Run it against the database the DB_* or DATABASE_URL variables point at (for
 * RDS, through the SSM tunnel in docs/context/AWS-DEPLOY.md, section 11.3).
 *
 *   npm run mis:team -- list
 *   npm run mis:team -- add <email> [<email> ...]
 *   npm run mis:team -- remove <email> [<email> ...]
 *
 * Never write the addresses into the repository; type them on the command line.
 */
import { MisError, systemAddMisTeamByEmail, systemListMisTeam, systemRemoveMisTeamByEmail } from '@/db/repositories/mis';

async function main() {
  const [command, ...emails] = process.argv.slice(2);
  if (command === 'list') {
    const members = await systemListMisTeam();
    if (!members.length) console.log('The MIS team is empty.');
    for (const m of members) console.log(`${m.email}  ${m.name ?? '-'}  (${m.role})`);
  } else if (command === 'add' && emails.length) {
    for (const email of emails) {
      try {
        const m = await systemAddMisTeamByEmail(email);
        console.log(`added   ${m.email}  ${m.name ?? '-'}  (${m.role})`);
      } catch (e) {
        const code = e instanceof MisError ? e.code : (e as Error).message;
        console.log(`skipped ${email}: ${code === 'no_account' ? 'no account with this email; invite them first (Firm people)' : code === 'not_staff' ? 'not a staff login' : code}`);
        process.exitCode = 1;
      }
    }
  } else if (command === 'remove' && emails.length) {
    for (const email of emails) console.log(`${(await systemRemoveMisTeamByEmail(email)) ? 'removed' : 'not on the team'} ${email}`);
  } else {
    console.log('Usage: npm run mis:team -- list | add <email>... | remove <email>...');
    process.exitCode = 2;
  }
  process.exit();
}

void main();
