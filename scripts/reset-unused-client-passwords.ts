/**
 * npm run clients:reset-unused-passwords [-- --yes]
 *
 * Client logins (Dec 2026, Farhath's choice 1). Clients made from the Ask VCFO card or from
 * Onboarding bulk create got a random password nobody was told, so they could never sign in. From
 * now on every new client gets the shared client temporary password (Secrets Manager, see
 * src/lib/password/client-temp-password.ts). This script gives the same password to the existing
 * clients who never signed in, so they can sign in and set their own.
 *
 * Who it touches, and nothing else: profiles with
 *   - role 'client', status 'active', is_demo false;
 *   - no row in user_sessions (every password sign-in writes one) and last_seen_at null;
 *   - no Microsoft or Google sign-in link (sign_in_links);
 *   - no pending client team invite (client_invites with accepted_at and revoked_at both null),
 *     because that invite's set-password link checks the current password hash;
 *   - must_change_password true (a client who changed their password has it false; so has every
 *     login made before migration 0082 on 10 Dec, so those are only listed, and touched only
 *     with `--include-unflagged`);
 *   - a password that is not already the client temporary password.
 * A client who ever signed in keeps their own password.
 *
 * What it changes on each: password_hash (bcrypt of the temporary password) and
 * must_change_password = true, so the client sets their own password at first sign-in. One
 * transaction; any error rolls all of it back.
 *
 * Dry run by default: it prints the counts and masked emails and changes nothing. `--yes` writes.
 * It never prints a password or a hash.
 *
 * The password comes from the secret that CLIENT_TEMP_PASSWORD_SECRET_ID names (default
 * `/vcfo/client-temp-password`). `--yes` refuses to run when that secret cannot be read, so
 * the value is always the one Farhath set, never a value from code.
 *
 * Production: `npm run clients:reset-unused-passwords:prod` (dry run), then with `-- --yes`,
 * through the SSM tunnel (scripts/demo-prod.mjs). Take an RDS snapshot first.
 */
import './load-env';

import bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { poolConfig } from '../src/db/client';
import { pickSecretValue, secretRegion } from '../src/lib/secrets/runtime-secret';
import { SHARED_TEMP_PASSWORD } from '../src/lib/password/temp-password';
import { describeTarget } from './demo-db';

export const DEFAULT_CLIENT_TEMP_PASSWORD_SECRET_ID = '/vcfo/client-temp-password';

/** a***@example.com: enough to recognise a client, not enough to read the address. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

async function readTempPassword(): Promise<string | null> {
  // Against production (the SSM tunnel sets DB_SECRET_ARN) only the secret counts, never a local env value.
  const local = process.env.DB_SECRET_ARN ? undefined : process.env.CLIENT_TEMP_PASSWORD?.trim();
  const secretId = process.env.CLIENT_TEMP_PASSWORD_SECRET_ID?.trim() || (local ? '' : DEFAULT_CLIENT_TEMP_PASSWORD_SECRET_ID);
  if (!secretId) return local || null;
  try {
    const client = new SecretsManagerClient({ region: secretRegion(secretId) });
    const out = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
    const value = pickSecretValue(out.SecretString, ['CLIENT_TEMP_PASSWORD', 'password', 'value']);
    return value && value.length >= 8 && value.length <= 128 ? value : null;
  } catch (err) {
    console.error(`Could not read the secret ${secretId}: ${err instanceof Error ? err.name : 'error'}`);
    return null;
  }
}

type Row = { id: string; email: string; password_hash: string | null; must_change_password: boolean; created_at: Date };

async function main() {
  const yes = process.argv.includes('--yes');
  const includeUnflagged = process.argv.includes('--include-unflagged');
  const temp = await readTempPassword();
  if (yes && !temp) {
    throw new Error('Refusing to write: the client temporary password secret could not be read. Set it first.');
  }

  const pool = new Pool({ ...poolConfig(), max: 1 });
  const client = await pool.connect();
  console.log(`Main database: ${describeTarget()}`);
  console.log(yes ? 'Writing (one transaction).\n' : 'Dry run: nothing is changed. Add --yes to write.\n');
  try {
    await client.query('BEGIN');
    const all = await client.query<{ n: string; signed_in: string }>(
      `SELECT count(*)::text AS n,
              count(*) FILTER (WHERE p.last_seen_at IS NOT NULL OR EXISTS (SELECT 1 FROM user_sessions s WHERE s.user_id = p.id))::text AS signed_in
         FROM profiles p
        WHERE p.role = 'client' AND p.status = 'active' AND p.is_demo IS NOT TRUE`,
    );
    const { rows } = await client.query<Row>(
      `SELECT p.id, p.email, p.password_hash, p.must_change_password, p.created_at
         FROM profiles p
        WHERE p.role = 'client' AND p.status = 'active' AND p.is_demo IS NOT TRUE
          AND p.last_seen_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM user_sessions s WHERE s.user_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM sign_in_links l WHERE l.profile_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM client_invites i
                           WHERE i.profile_id = p.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL)
        ORDER BY p.created_at`,
    );
    const pendingInvites = await client.query<{ n: string }>(
      `SELECT count(DISTINCT i.profile_id)::text AS n FROM client_invites i
         JOIN profiles p ON p.id = i.profile_id
        WHERE p.role = 'client' AND p.status = 'active' AND p.is_demo IS NOT TRUE
          AND i.accepted_at IS NULL AND i.revoked_at IS NULL`,
    );

    const already: Row[] = [];
    const change: Row[] = [];
    const unflagged: Row[] = [];
    for (const r of rows) {
      if (!r.must_change_password && !includeUnflagged) {
        unflagged.push(r);
        continue;
      }
      const onTemp = Boolean(r.password_hash) && temp !== null && (await bcrypt.compare(temp, r.password_hash!));
      (onTemp ? already : change).push(r);
    }
    const onCodeDefault = temp === SHARED_TEMP_PASSWORD;

    console.log(`Active clients: ${all.rows[0]?.n ?? 0}, of whom ${all.rows[0]?.signed_in ?? 0} signed in at least once (not touched).`);
    console.log(`Clients with a pending team invite: ${pendingInvites.rows[0]?.n ?? 0} (not touched; their set-password link still works).`);
    console.log(`Never signed in: ${rows.length}`);
    if (temp) console.log(`  already on the temporary password: ${already.length}`);
    else console.log('  (the secret was not read, so clients already on it cannot be told apart)');
    if (unflagged.length) {
      console.log(`  not flagged to change their password, left alone (add --include-unflagged to include): ${unflagged.length}`);
      for (const r of unflagged) console.log(`    ${maskEmail(r.email)}  created ${r.created_at.toISOString().slice(0, 10)}`);
    }
    console.log(`  would get the temporary password: ${change.length}`);
    for (const r of change) {
      console.log(`    ${maskEmail(r.email)}  created ${r.created_at.toISOString().slice(0, 10)}${r.password_hash ? '' : '  (no password at all)'}`);
    }
    if (onCodeDefault) console.log('\nNote: the secret holds the same value as the old shared default in code.');

    if (yes && change.length) {
      const hash = await bcrypt.hash(temp!, 10);
      const ids = change.map((r) => r.id);
      const res = await client.query(
        `UPDATE profiles SET password_hash = $1, must_change_password = true, updated_at = now()
          WHERE id = ANY ($2::uuid[]) AND role = 'client' AND last_seen_at IS NULL`,
        [hash, ids],
      );
      if (res.rowCount !== ids.length) throw new Error(`Expected ${ids.length} rows, updated ${res.rowCount}; rolled back.`);
      await client.query('COMMIT');
      console.log(`\nDone: ${res.rowCount} client(s) now have the temporary password and must change it at first sign-in.`);
    } else {
      await client.query('ROLLBACK');
      console.log(yes ? '\nNothing to change.' : `\nDry run done. ${change.length} client(s) would change.`);
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
