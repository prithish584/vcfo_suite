# infra/ — AWS deployment (Stage 2)

Not needed for the local pilot. Terraform for one production environment in
`ap-south-1`: App Runner + RDS Postgres + S3/KMS + Secrets Manager + SES +
Budget + AWS Backup. **Since the SOC 2 remediation (October 2026) RDS is private**:
App Runner reaches it through a VPC connector, and a fck-nat NAT instance gives the VPC
outbound internet. The Terraform for that network (`private-db.tf` and others) is only on
the owner's laptop and not in git yet, so `network.tf` and the `main.tf` header here still
describe the old public pilot. See `docs/context/AWS-DEPLOY.md` §11.

## One-time prerequisites

- Terraform >= 1.10 (`~/.local/bin/terraform` on the build laptop)
- AWS CLI signed in: `aws login --profile vcfo`. Terraform's SDK does not read
  the CLI's login session, so export it first for every terraform command:
  ```bash
  eval "$(aws configure export-credentials --profile vcfo --format env)"
  ```
- Remote state bucket `vcfo-suite-tfstate-600627321277` (versioned, private;
  created by hand once). S3 native locking, no DynamoDB.
- `terraform.tfvars` (gitignored): `alert_emails`, `email_from`, `ses_identity`.
- Activate the `project` cost allocation tag once in Billing > Cost allocation
  tags after the first apply (the key must exist on a resource first). The
  budget filter reads $0 until then.

## First deploy

```bash
cd infra && terraform init
# 1. Everything except the App Runner service (it needs an image to exist).
TARGETS=$(grep -hoE '^resource "[a-z0-9_]+" "[a-z0-9_]+"' *.tf \
  | grep -v apprunner_service \
  | sed -E 's/resource "([^"]+)" "([^"]+)"/-target=\1.\2/' | tr '\n' ' ')
terraform plan $TARGETS -out=tfplan-1 && terraform apply tfplan-1

# 2. Build + push the image (repo root).
aws ecr get-login-password --profile vcfo | docker login --username AWS --password-stdin 600627321277.dkr.ecr.ap-south-1.amazonaws.com
docker build -t vcfo-suite:local .
docker tag vcfo-suite:local 600627321277.dkr.ecr.ap-south-1.amazonaws.com/vcfo-suite:latest
docker push 600627321277.dkr.ecr.ap-south-1.amazonaws.com/vcfo-suite:latest

# 3. Full apply — App Runner comes up and prints app_url.
terraform apply

# 4. Feed the URL back so AUTH_URL / SITE_URL are set, then re-apply.
echo 'site_url = "https://xxxx.ap-south-1.awsapprunner.com"' >> terraform.tfvars
terraform apply

# 5. Migrate from inside the VPC through the SSM tunnel on the NAT instance
#    (AWS-DEPLOY.md §11.3). RDS is private: never open it for this.
node scripts/db-env-prod.mjs   # prints the tunnel command and the DB_* exports
# run the tunnel in one terminal, paste the exports in another, then:
npm run db:migrate
```

## Every later deploy

Automatic. When CI passes on `main` (a merged pull request), `.github/workflows/deploy.yml` runs.
It logs in to AWS with OIDC (the role in `github-deploy.tf`, no stored keys), then:

1. builds the image and pushes it as `:<commit sha>` only;
2. runs `node scripts/demo-prod.mjs --deploy-migrate` (`scripts/deploy-migrate.ts`) through
   the SSM tunnel: when the commit adds a migration that the main or demo database lacks,
   it takes the snapshot `vcfo-suite-db-before-deploy-<sha>-<UTC time>`, waits for it,
   applies the migrations to `vcfo` and then `vcfo_demo`, and checks both. Most deploys have
   no new migration, and this step changes nothing;
3. points `:latest` at the new image, and App Runner redeploys;
4. waits until App Runner finishes.

A failed build or migration stops the run before step 3, so the old version keeps
running. A failed migration rolls back inside its transaction, and the log names the
snapshot to restore. A rerun of an old Deploy run does not release its image when
production already runs a newer commit. `src/db/migration-journal.test.ts` (in CI) keeps
the migration journal in time order; the drizzle migrator skips a migration older than
the newest applied one, and the deploy refuses one before it takes a snapshot. The run also turns red
if App Runner fails. Daily work happens on the `development` branch; a pull request
from `development` into `main` is the deploy.

Migrations go live a few minutes before the new code, so they must not break the code
that is still running. Add tables and columns in one release; drop or rename the old
ones in a later release. To undo a migration, restore its snapshot. Pre-deploy
snapshots are kept until someone deletes them.

To see what a deploy would apply, run `npm run db:deploy-migrate:prod -- --check`.
Without `--check`, the same command does step 2 by hand.

Rollback: point `:latest` at an older commit's image. App Runner redeploys it.

```bash
SHA=<older commit sha>
MANIFEST=$(aws ecr batch-get-image --repository-name vcfo-suite --image-ids imageTag=$SHA --query 'images[0].imageManifest' --output text)
aws ecr put-image --repository-name vcfo-suite --image-tag latest --image-manifest "$MANIFEST"
```

Manual deploy (the workflow is down) — push a new `:latest` by hand:

```bash
docker build --build-arg BUILD_SHA=$(git rev-parse --short=7 HEAD) --build-arg BUILD_TIME=$(date -u +%FT%TZ) -t vcfo-suite:local . && docker tag vcfo-suite:local 600627321277.dkr.ecr.ap-south-1.amazonaws.com/vcfo-suite:latest && docker push 600627321277.dkr.ecr.ap-south-1.amazonaws.com/vcfo-suite:latest
```

Schema changes on a manual deploy: run `npm run db:deploy-migrate:prod` before the
push (it snapshots, then migrates both databases). `drizzle.config.ts` reads the rotating RDS master secret through your AWS CLI login
at connect time; there is no production `DATABASE_URL` any more.

## Switching to the rotating DB password (done; kept for a fresh stack)

SOC 2 finding #370: the `vcfo-suite/DATABASE_URL` secret never rotates. With
`db_managed_password = true` RDS owns the master password, keeps it in its own
secret and rotates it every 7 days; the app reads it per new connection
(`src/db/client.ts`, `DB_SECRET_ARN`). Do it in this order:

1. Deploy an image that contains the new `src/db/client.ts` while the flag is
   still false. With `DATABASE_URL` set the app behaves exactly as before.
2. At night, set `db_managed_password = true` in tfvars and apply **twice, back
   to back**. The first apply switches RDS to the managed password (the old
   password stops working); the second sees the new secret's ARN and moves App
   Runner to `DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/`DB_SECRET_ARN`. Expect
   2 to 5 minutes of failed new DB connections while App Runner redeploys. If
   the second plan shows no App Runner change, RDS has not finished: check
   `aws rds describe-db-instances` for `MasterUserSecret` and plan again.
3. Log in to the app. Then run
   `aws secretsmanager rotate-secret --secret-id <MasterUserSecret ARN>` (or
   `aws rds modify-db-instance --db-instance-identifier vcfo-suite-db
   --rotate-master-user-password --apply-immediately`), wait a minute, and
   confirm the app still logs in and loads pages. Then check that
   `MasterUserSecret.SecretStatus` in `describe-db-instances` is `active`, not
   `impaired`: `impaired` means the deny-all secret policy blocks RDS's own
   rotation, and the policy needs an exception for AWS services.
4. The second apply deletes the old `DATABASE_URL` secret with a 7-day recovery
   window. Turning the flag off inside that window fails on the secret name;
   restore the secret (`aws secretsmanager restore-secret`) and import it first.

## Private database (db_private)

`db_private = true` makes RDS private (SOC 2 #303, #85, #70): App Runner reaches it
through a VPC connector, and the private subnets reach the internet through one
small NAT instance (`private-db.tf`, about $7 a month). After development, swap
the NAT instance for a NAT gateway; the rest stays.

Cut-over (about 5-10 minutes of errors while App Runner moves to the connector):

1. Take an RDS snapshot.
2. `terraform apply -var db_private=true`, then set the variable's default to true
   so later applies keep it.
3. Log in, send one email, open Ask VCFO and an Outlook connection.

Rollback: apply with `db_private = false`; RDS becomes public again and App
Runner returns to default egress.

Database access from a laptop (db:migrate) goes through an SSM tunnel on the NAT
instance. Install the AWS Session Manager plugin once, then:

```bash
NAT=$(aws ec2 describe-instances --filters Name=tag:Name,Values=vcfo-suite-nat \
  Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)
aws ssm start-session --target "$NAT" --document-name AWS-StartPortForwardingSessionToRemoteHost \
  --parameters host=vcfo-suite-db.ctiq24mcyaje.ap-south-1.rds.amazonaws.com,portNumber=5432,localPortNumber=15432
```

Keep that running. TLS is verified against the RDS host name, so do not use
`localhost`: add `127.0.0.1 vcfo-suite-db.ctiq24mcyaje.ap-south-1.rds.amazonaws.com`
to `/etc/hosts` while you work, and use the URL from `node scripts/db-url-prod.mjs`
with the port changed to 15432. Remove the hosts line afterwards.

The NAT instance patches through `dnf` on Amazon Linux 2023. Run
`sudo dnf upgrade -y && sudo reboot` through `aws ssm start-session --target "$NAT"`
once a month (the reboot cuts app internet for about a minute).

## Email (SES)

`EMAIL_PROVIDER=ses`, From = `var.email_from`. The domain identity's three
DKIM CNAMEs are in `terraform output ses_dkim_cnames` — publish them at the DNS
host. The account starts in the SES **sandbox** (verified recipients only,
200/day): request production access in the SES console before inviting real
clients.

## Custom domain

`var.app_domain` (tfvars) creates the App Runner custom-domain association;
output `custom_domain_dns` lists the CNAMEs to add at the registrar (app host
+ ACM validation). Once the association is ACTIVE, set
`site_url = "https://<app_domain>"` and apply again. The live domain is
`vcfosuite.com` (main domain since 1 Dec 2026). Its association was added by
hand on App Runner, outside Terraform.

## Outlook connect (Microsoft Graph)

Azure app registration "VCFO Suite Outlook" needs redirect
`https://vcfosuite.com/api/outlook/callback` and delegated `Mail.Send`,
`User.Read`, `offline_access`. Set `azure_ad_client_id`, `azure_ad_tenant_id`,
`azure_ad_client_secret` in `terraform.tfvars` (gitignored) and apply — the
secret lands in Secrets Manager `vcfo-suite/AZURE_AD_CLIENT_SECRET` (first value
only), the ids and the secret's ARN (`AZURE_AD_CLIENT_SECRET_SECRET_ID`) in App
Runner env. Leave all three empty to deploy without the feature. M7: rotate every 6
months (SOC 2 exception 372) with `put-secret-value`; the app reads it at runtime,
so no apply and no redeploy (AWS-DEPLOY.md §11.1).

## Ask VCFO (in-app assistant)

**Provider (2026-11-10):** the default is now Amazon Bedrock in ap-south-1 with India data residency
(`ask_vcfo_llm_provider = "bedrock"`, `ask_vcfo_data_residency = "india"`), which needs no Anthropic
key. Before applying it, follow `docs/specs/ask-vcfo/BEDROCK-INDIA.md` (model access, profile ids,
retention `none` in both India regions). The Anthropic API steps below apply only with
`ask_vcfo_llm_provider = "anthropic"` and `ask_vcfo_data_residency = "none"`.

Off until `ask_vcfo_enabled = true`. The Anthropic API key never goes through
Terraform: you create the secret by hand, Terraform only looks it up by name.

1. Secrets Manager (ap-south-1) → **Store a new secret** → *Other type of
   secret* → **Plaintext** tab → paste only the key (`sk-ant-…`, no quotes, no
   JSON) → name it `/vcfo/ask-vcfo/anthropic-api-key` → store.
2. Migrate RDS first (Ask VCFO tables are migrations `0021`–`0023`):
   `npm run db:migrate` through the SSM tunnel (AWS-DEPLOY.md §11.3).
3. In `terraform.tfvars` add `ask_vcfo_enabled = true`.
4. `terraform plan` — expect only the App Runner service (three env vars, one of
   them the secret's ARN as `ANTHROPIC_API_KEY_SECRET_ID`) and the app role
   policy (read the new secret) to change.
5. `terraform apply`. App Runner redeploys; "Ask VCFO" appears for client,
   admin and super admin.

Optional features (all off by default): add e.g.
`ask_vcfo_features = ["C1", "C4"]` to `terraform.tfvars`. Ids: C1 daily nudge,
C2 explain a document, C3 field help, C4 monthly status brief, C5 "what if I
miss it", A1 question gaps (shows clients a notice that the firm can see their
questions).

Rotate the key (every 90 days, SOC 2 exception 376): put a new value on the same
secret. M7: the app reads it at runtime (10-minute cache, re-read on a 401), so no
redeploy is needed. Turn off: `ask_vcfo_enabled = false`
and apply. Knowledge-source indexing runs in-process until Inngest cloud keys
are set.

## M7: console grants and rotation helpers (`soc-runtime.tf`)

- `aws_iam_role_policy.app_console_soc_read`: read-only grants for the developer
  console's SOC 2 cards (DescribeSecret on the vCFO secrets, the Backup plan and
  vault, EC2 Describe for the NAT, the VPC connector, the RDS instance).
- `auth_secret_previous_enabled`: makes `vcfo-suite/AUTH_SECRET_PREVIOUS` (value by
  hand) and injects it, for an AUTH_SECRET rotation without sign-outs.
- `credentials_key_enabled`: makes `vcfo-suite/CREDENTIALS_ENCRYPTION_KEY` (value by
  hand) and injects it. Put the value in before you turn the flag on: App Runner
  will not start with an empty secret.
- `ignore_changes` on the AUTH_SECRET and Azure secret versions, so an apply never
  puts back a value that was rotated by hand.

## Card agents: live browser and GSTZen (`live-browser.tf`)

Both are off by default (`live_browser_enabled = false`, `gstzen_enabled = false`), so a plan on
the current state creates nothing. The broker and its rules are in `services/live-browser/README.md`
and `docs/context/notes/live-browser.md`.

`live_browser_enabled = true` (needs `db_private = true`) adds:

- an Elastic IP on the NAT instance: the one fixed address MCA and GSTN see (proposed G23); the
  NAT's address changes once, when the EIP attaches;
- ECR `vcfo-suite-live-browser`, an ECS cluster and one Fargate task (2 vCPU, 4 GB, x86_64) in the
  private subnets, logs in `/ecs/vcfo-suite-live-browser` for 180 days, a task role with no
  permissions and an execution role that reads only the shared secret;
- an internet-facing ALB on `live_browser_domain` (default `live.sbctrack.in`): HTTPS with WebSocket
  upgrade and a one-hour idle timeout; the stream and PDF routes are open (each needs a Suite-signed
  token); the control routes are forwarded only from the NAT's EIP (App Runner's egress); everything
  else gets 403 from the ALB; only the ALB's security group reaches the task;
- `vcfo-suite/LIVE_BROWSER_SHARED_SECRET` (value by hand), readable by the app role, the broker's
  execution role and the secret admins;
- App Runner env `LIVE_BROWSER_URL`, `LIVE_BROWSER_PUBLIC_URL` and the secret
  `LIVE_BROWSER_SHARED_SECRET`.

`gstzen_enabled = true` adds App Runner env `GSTZEN_BASE_URL`, `GSTZEN_USERNAME` and the secrets
`vcfo-suite/GSTZEN_PASSWORD` and `vcfo-suite/GSTZEN_API_TOKEN` (values by hand).

```bash
terraform apply -target=aws_secretsmanager_secret.live_browser_secret -target=aws_acm_certificate.live_browser
aws secretsmanager put-secret-value --secret-id vcfo-suite/LIVE_BROWSER_SHARED_SECRET --secret-string "$(openssl rand -hex 32)"
terraform output live_browser_certificate_dns     # add the record at the registrar, wait for ISSUED
docker build -f services/live-browser/Dockerfile -t "$(terraform output -raw live_browser_ecr_url):latest" .
docker push "$(terraform output -raw live_browser_ecr_url):latest"
terraform apply
terraform output live_browser_alb_dns             # CNAME live.sbctrack.in to it
```

Then an admin switches the browser route on in Settings > Agents. Nothing fills a live portal
until the pack is `cs-cleared` and named in `ASSIST_LIVE_PACKS`; until then sessions open the mock
portal the broker serves inside the task (`live_browser_mock_portal`).

## Not here yet

- The private network files (VPC connector, NAT instance, private subnets) in git:
  they are on the owner's laptop only
- Inngest cloud keys (compliance digests), WhatsApp EUM number
