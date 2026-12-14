#!/usr/bin/env node
/**
 * One command to seed (or remove) the named demo clients on PRODUCTION.
 *
 *   npm run demo:seed:prod
 *   npm run demo:clean:prod
 *
 * Production RDS is private and has no DATABASE_URL, so a script from a laptop
 * reaches it only through an SSM port forward on the NAT instance
 * (docs/context/AWS-DEPLOY.md). `scripts/db-env-prod.mjs` prints the two steps
 * to do that by hand; this wrapper does them for you and tidies up after:
 *
 *   1. Ask AWS, with your own credentials, for the RDS endpoint, its managed
 *      master secret and the NAT instance.
 *   2. Read the App Runner service's own environment variables, so the script
 *      writes document placeholders to the same S3 bucket the app reads.
 *   3. Open the port forward, wait for the local port to answer.
 *   4. Run scripts/seed-demo-clients.ts through it.
 *   5. Close the port forward, whatever happened.
 *
 * No password is ever printed or stored: the script reads the rotating RDS
 * secret itself when it connects.
 *
 * Needs the AWS CLI, the Session Manager plugin, and credentials for the
 * account that holds the deployment.
 *
 * Options: --remove (take the demo data out again), --db <identifier>,
 * --region <region>, --port <local port>, --nat <instance id>,
 * --service <App Runner service name>.
 *
 * `--demo-logins` runs scripts/seed-demo-logins.ts instead (npm run db:seed-demo-logins:prod):
 * the shared demo lead and client logins and their demo companies, flagged `is_demo`.
 *
 * PLAN H2 (the demo logins in their own database, DEMO_DB_NAME, default `vcfo_demo`):
 * `--migrate-demo` runs scripts/migrate-demo.ts (npm run db:migrate-demo:prod): creates the demo
 * database on the same RDS instance if it is missing and applies every migration to it.
 * `--remove-demo-from-main` runs scripts/remove-demo-from-main.ts (npm run
 * db:remove-demo-from-main:prod): a dry run of deleting the old `is_demo` rows from the main
 * database; add `--yes` to delete, which first takes a manual RDS snapshot and waits for it.
 *
 * `--onboard-load` runs scripts/onboarding-load.ts (npm run onboarding:load:prod -- …): onboards one
 * existing project from its SharePoint folder as a named admin (client onboarding). Every argument
 * after `--onboard-load` goes to that script; it is a dry run unless `--apply` is among them. It also
 * reads, from the App Runner service, the SharePoint and Microsoft 365 settings and the AUTH_SECRET
 * values the app seals Microsoft 365 tokens with, so the script can read SharePoint as that person.
 * Those values go to the child process only; nothing is printed. CLIENT_MESSAGES is forced off.
 *
 * `--deploy-migrate` runs scripts/deploy-migrate.ts (npm run db:deploy-migrate:prod; the deploy
 * workflow's migration step): when the main or demo database lacks a migration, it takes a manual
 * RDS snapshot, waits for it, applies the migrations to both and checks them. Add `--check` to only
 * list what it would apply.
 *
 * `--reset-clients` runs scripts/reset-client-data.ts instead of the demo seed
 * (npm run clients:reset:prod). It only counts unless `--yes` is also given; with
 * `--yes` it first takes a manual RDS snapshot and waits for it, so the deleted
 * test data can be restored from the snapshot if anything was wanted after all.
 */
import { execFileSync, spawn } from 'node:child_process';
import { connect } from 'node:net';
import process from 'node:process';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const remove = process.argv.includes('--remove');
const resetClients = process.argv.includes('--reset-clients');
// `--reset-unused-client-passwords` runs scripts/reset-unused-client-passwords.ts (npm run
// clients:reset-unused-passwords:prod): a dry run unless `--yes`; `--include-unflagged` goes through.
const resetUnusedPasswords = process.argv.includes('--reset-unused-client-passwords');
const migrate = process.argv.includes('--migrate');
// `--demo-logins` runs scripts/seed-demo-logins.ts (npm run db:seed-demo-logins:prod).
const demoLogins = process.argv.includes('--demo-logins');
const migrateDemo = process.argv.includes('--migrate-demo');
const removeDemoFromMain = process.argv.includes('--remove-demo-from-main');
const onboardLoad = process.argv.includes('--onboard-load');
// `--migration-status` runs scripts/migration-status.ts (npm run db:migration-status:prod): read-only,
// the migrations each database holds against this checkout.
const migrationStatus = process.argv.includes('--migration-status');
const deployMigrate = process.argv.includes('--deploy-migrate');
const onboardArgs = onboardLoad ? process.argv.slice(process.argv.indexOf('--onboard-load') + 1) : [];
const confirmed = process.argv.includes('--yes');
const dbId = arg('db', 'vcfo-suite-db');
const region = arg('region', process.env.AWS_REGION || 'ap-south-1');
const localPort = Number(arg('port', '15432'));
const serviceName = arg('service', '');

function aws(args, { quiet = false } = {}) {
  const out = execFileSync('aws', [...args, '--region', region, '--output', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', quiet ? 'pipe' : 'inherit'],
  });
  return JSON.parse(out);
}

/** Wait until something is listening on the forwarded port. */
async function waitForPort(port, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const open = await new Promise((resolve) => {
      const socket = connect({ host: '127.0.0.1', port });
      const done = (value) => {
        socket.destroy();
        resolve(value);
      };
      socket.once('connect', () => done(true));
      socket.once('error', () => done(false));
      socket.setTimeout(2000, () => done(false));
    });
    if (open) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

/* ---- 1. The database ---- */

console.log(`Looking up ${dbId} in ${region}…`);
const instance = aws(['rds', 'describe-db-instances', '--db-instance-identifier', dbId])
  .DBInstances?.[0];
if (!instance) throw new Error(`No RDS instance named ${dbId}`);
const secretArn = instance.MasterUserSecret?.SecretArn;
if (!secretArn) {
  throw new Error(`${dbId} does not use an RDS-managed password (db_managed_password is off)`);
}
if (instance.PubliclyAccessible) {
  console.error(`WARNING: ${dbId} is publicly accessible. It should be private.`);
}
const host = instance.Endpoint.Address;
const port = instance.Endpoint.Port;

let nat = arg('nat', '');
if (!nat) {
  const res = aws([
    'ec2',
    'describe-instances',
    '--filters',
    'Name=tag:project,Values=vcfo-suite',
    'Name=instance-state-name,Values=running',
  ]);
  const found = (res.Reservations ?? [])
    .flatMap((r) => r.Instances ?? [])
    .find((i) =>
      /nat/i.test(
        `${(i.Tags ?? []).find((t) => t.Key === 'Name')?.Value ?? ''} ${i.IamInstanceProfile?.Arn ?? ''}`,
      ),
    );
  nat = found?.InstanceId ?? '';
}
if (!nat) {
  throw new Error('No running NAT instance found — pass --nat <instance id>');
}

/* ---- 1b. A snapshot before a reset that deletes ---- */

if ((resetClients || removeDemoFromMain) && confirmed) {
  const snapshotId = `${dbId}-before-${removeDemoFromMain ? 'demo-removal' : 'client-reset'}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
  console.log(`Taking RDS snapshot ${snapshotId} before deleting anything…`);
  aws(['rds', 'create-db-snapshot', '--db-instance-identifier', dbId, '--db-snapshot-identifier', snapshotId]);
  execFileSync(
    'aws',
    ['rds', 'wait', 'db-snapshot-available', '--db-snapshot-identifier', snapshotId, '--region', region],
    { stdio: 'inherit' },
  );
  console.log(`Snapshot ${snapshotId} is available.\n`);
}

/* ---- 2. Storage, from the running service's own configuration ---- */

const storageEnv = {};
const onboardEnv = {};
try {
  const services = aws(['apprunner', 'list-services'], { quiet: true }).ServiceSummaryList ?? [];
  const match = serviceName
    ? services.find((s) => s.ServiceName === serviceName)
    : services.find((s) => /vcfo/i.test(s.ServiceName));
  if (match) {
    const described = aws(['apprunner', 'describe-service', '--service-arn', match.ServiceArn], {
      quiet: true,
    });
    const vars =
      described.Service?.SourceConfiguration?.ImageRepository?.ImageConfiguration
        ?.RuntimeEnvironmentVariables ?? {};
    for (const key of ['S3_BUCKET', 'S3_REGION', 'DEMO_DB_NAME']) {
      if (vars[key]) storageEnv[key] = vars[key];
    }
    if (onboardLoad) {
      // The loader reads SharePoint as a person, through their stored Microsoft 365 connection.
      for (const key of [
        'SHAREPOINT_SITE_URL',
        'SHAREPOINT_CLIENTS_PATH',
        'AZURE_AD_CLIENT_ID',
        'AZURE_AD_TENANT_ID',
        'AZURE_AD_CLIENT_SECRET_SECRET_ID',
        'FIRM_EMAIL_DOMAINS',
        'OUTBOUND_EXEMPT_PURPOSES',
      ]) {
        if (vars[key]) onboardEnv[key] = vars[key];
      }
      const secrets =
        described.Service?.SourceConfiguration?.ImageRepository?.ImageConfiguration
          ?.RuntimeEnvironmentSecrets ?? {};
      for (const key of ['AUTH_SECRET', 'AUTH_SECRET_PREVIOUS']) {
        if (!secrets[key]) continue;
        onboardEnv[key] = execFileSync(
          'aws',
          ['secretsmanager', 'get-secret-value', '--secret-id', secrets[key], '--query', 'SecretString', '--output', 'text', '--region', region],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
        ).trim();
      }
      console.log(
        `Onboarding loader: SharePoint ${onboardEnv.SHAREPOINT_SITE_URL ? 'configured' : 'NOT configured'}, ` +
          `token key ${onboardEnv.AUTH_SECRET ? 'read' : 'NOT read'}.`,
      );
    }
    console.log(
      `App Runner service ${match.ServiceName}: ` +
        (storageEnv.S3_BUCKET ? `bucket ${storageEnv.S3_BUCKET}` : 'no S3_BUCKET in its env'),
    );
  } else {
    console.log('No App Runner service found — falling back to the S3 settings in your env.');
  }
} catch {
  console.log('Could not read the App Runner configuration — falling back to your own S3 settings.');
}

/* ---- 3. The tunnel ---- */

// A tunnel left over from an earlier run still holds the port; a new one could not bind it, and the
// work would run through the old tunnel while this script reported a failure.
if (await waitForPort(localPort, 1500)) {
  console.error(`Port ${localPort} is already in use, probably by a tunnel left from an earlier run.`);
  console.error('Stop it (for example: pkill -f session-manager-plugin) or pass --port <another port>, then run this again.');
  process.exit(1);
}

console.log(`Opening the port forward ${localPort} → ${host}:${port} through ${nat}…`);
/** The script this run starts once the tunnel is up; stopped if the tunnel dies under it. */
let child = null;
const tunnel = spawn(
  'aws',
  [
    'ssm',
    'start-session',
    '--region',
    region,
    '--target',
    nat,
    '--document-name',
    'AWS-StartPortForwardingSessionToRemoteHost',
    '--parameters',
    JSON.stringify({
      host: [host],
      portNumber: [String(port)],
      localPortNumber: [String(localPort)],
    }),
  ],
  // Its own process group, so closing it also stops the session-manager-plugin it starts.
  { stdio: ['ignore', 'pipe', 'inherit'], detached: true },
);
tunnel.stdout.on('data', () => {});

let closed = false;
const closeTunnel = () => {
  if (closed) return;
  closed = true;
  try {
    process.kill(-tunnel.pid, 'SIGTERM');
  } catch {
    tunnel.kill('SIGTERM');
  }
};
process.on('SIGINT', () => {
  closeTunnel();
  process.exit(130);
});
process.on('exit', closeTunnel);

tunnel.on('exit', (code) => {
  if (!closed) {
    console.error(`The port forward exited early (code ${code}).`);
    console.error('Check that the Session Manager plugin is installed and your credentials work.');
    child?.kill('SIGTERM');
    process.exit(1);
  }
});

if (!(await waitForPort(localPort))) {
  closeTunnel();
  throw new Error(`Nothing is listening on 127.0.0.1:${localPort} — the port forward did not open`);
}
console.log('Tunnel is up.\n');

/* ---- 4. The seed (or the client reset) ---- */

const seed = (child = spawn(
  process.execPath,
  [
    ...(migrate ? ['node_modules/drizzle-kit/bin.cjs', 'migrate'] : ['--conditions=react-server', '--import', 'tsx']),
    ...(migrate ? [] : resetClients
      ? ['scripts/reset-client-data.ts', ...(confirmed ? ['--yes'] : [])]
      : resetUnusedPasswords
        ? ['scripts/reset-unused-client-passwords.ts', ...(confirmed ? ['--yes'] : []), ...(process.argv.includes('--include-unflagged') ? ['--include-unflagged'] : [])]
      : removeDemoFromMain
        ? ['scripts/remove-demo-from-main.ts', ...(confirmed ? ['--yes'] : [])]
      : migrateDemo
        ? ['scripts/migrate-demo.ts']
      : onboardLoad
        ? ['scripts/onboarding-load.ts', ...onboardArgs]
      : migrationStatus
        ? ['scripts/migration-status.ts']
      : deployMigrate
        ? ['scripts/deploy-migrate.ts', ...(process.argv.includes('--check') ? ['--check'] : [])]
      : demoLogins
        ? ['scripts/seed-demo-logins.ts']
        : ['scripts/seed-demo-clients.ts', ...(remove ? ['--remove'] : [])]),
  ],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      DB_SECRET_ARN: secretArn,
      DB_HOST: '127.0.0.1',
      DB_PORT: String(localPort),
      DB_NAME: instance.DBName,
      DB_USER: instance.MasterUsername,
      DB_SSL_SERVERNAME: host,
      NODE_EXTRA_CA_CERTS: 'certs/rds-global-bundle.pem',
      AWS_REGION: region,
      // Real S3, not the local MinIO values that may sit in .env.local. Empty
      // strings read as "unset" in src/storage/s3.ts, so the AWS SDK falls back
      // to the default endpoint and your own credentials.
      S3_ENDPOINT: '',
      S3_FORCE_PATH_STYLE: 'false',
      S3_ACCESS_KEY_ID: '',
      S3_SECRET_ACCESS_KEY: '',
      S3_REGION: storageEnv.S3_REGION ?? region,
      ...(storageEnv.S3_BUCKET ? { S3_BUCKET: storageEnv.S3_BUCKET } : {}),
      ...(storageEnv.DEMO_DB_NAME ? { DEMO_DB_NAME: storageEnv.DEMO_DB_NAME } : {}),
      ...onboardEnv,
      // The deploy's migration step snapshots this instance before it changes anything.
      ...(deployMigrate ? { DB_INSTANCE_ID: dbId } : {}),
      // The loader sends nothing, and the gate stays shut for anything it might reach.
      ...(onboardLoad ? { CLIENT_MESSAGES: 'off' } : {}),
    },
  },
));

seed.on('exit', (code) => {
  closeTunnel();
  console.log('\nTunnel closed.');
  process.exit(code ?? 1);
});
