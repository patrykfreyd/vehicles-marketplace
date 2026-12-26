# Deployment Runbook

Local development and automated promotion through Test → Production, per
[`plans/02-environments-infrastructure.md`](../plans/02-environments-infrastructure.md).
GitHub Actions implements the deployment pipeline in
[`plans/35-cicd-deployment-pipeline.md`](../plans/35-cicd-deployment-pipeline.md).

## Current status

- **Local**: fully usable now (§1 below).
- **Test**: the first hosted development environment. Provision it and
  configure GitHub using §2 before enabling routine deployments.
- **Production**: provisioning and approval setup are deferred until every
  development plan is implemented and validated on Test. The sole required
  reviewer will be the repository owner.
  See §3.
- **Mobile**: the EAS workflow is ready for project and store onboarding
  when development moves to mobile distribution. See §8.
- **VPS provider**: [OVH](https://www.ovhcloud.com/), VPS-2 tier, for both
  Test and Production when the time comes. Every command below is plain
  Ubuntu + Docker and works unchanged on any provider if that ever changes.
- **Domain**: set each host's public HTTPS `APP_URL` and `API_URL` in its
  `.env`. Caddy, web client configuration and canonical URLs use these
  host-specific values at runtime.

## 1. Local

Two supported modes — pick whichever fits what you're doing:

### Hybrid (recommended for day-to-day dev)

Postgres + Redis in Docker, `web`/`api`/`worker` run directly on the host
via `pnpm dev` for the fastest hot reload:

```sh
cp .env.example .env.local   # first time only; fill in real values as later plans need them
docker compose --env-file .env.local -f docker-compose.yml -f docker-compose.local.yml up -d postgres redis
pnpm dev
```

### Full Docker (closest to Test/Production)

Everything — including `web`/`api`/`worker` — runs in containers:

```sh
docker compose --env-file .env.local -f docker-compose.yml -f docker-compose.local.yml up -d
```

Add `--profile proxy` to also start Caddy and go through the reverse proxy
at `http://localhost` / `http://api.localhost` instead of hitting
`web`/`api` directly on their published ports.

Either way, run migrations/seed once Postgres is up:

```sh
pnpm db:migrate:dev && pnpm db:seed
```

`db:migrate:dev` is Local-only — it can create a new migration from a
schema change as well as apply existing ones, which needs interactive
shadow-database support `migrate deploy` deliberately doesn't have. Test
and Production only ever run migrations that were already created and
committed locally (§2.2 below).

**Important**: in Full Docker mode, `DATABASE_URL`/`REDIS_URL` in
`.env.local` need `postgres`/`redis` as the hostname (the Docker service
names), not `localhost` — see the comments in `.env.example`. Switch the
hostname back to `localhost` when going back to Hybrid mode.

Only each app's own `apps/<name>` directory is bind-mounted in Full Docker
mode, not the whole repo (see the comments in `docker-compose.local.yml`
for why: pnpm's workspace symlinks don't survive being bind-mounted from a
Windows/macOS host into the Linux container). That means editing a shared
`packages/*` file isn't picked up live — rebuild the image
(`docker compose ... build <service>`) to pick it up. On top of that,
`node --watch` (used by `api`/`worker` for hot reload) has been observed to
not fire automatically on every Docker Desktop file-sharing backend even
though the bind-mounted file content updates correctly — if a saved change
to `apps/api`/`apps/worker` doesn't seem to take effect, confirm with
`docker compose ... restart api` (or `worker`) rather than assuming the
mount is broken. This is one more reason Hybrid mode is the recommended
default for day-to-day iteration; Full Docker mode is for validating the
container shape, not fast iteration.

Bring everything down with `docker compose -f docker-compose.yml -f docker-compose.local.yml down` (add `-v` to also drop the anonymous
`node_modules` volumes, e.g. after a dependency change).

## 2. Test

Test is the hosted development environment (`APP_ENV=test`). All three
application images are built on GitHub and tagged with the full commit SHA.
The images target `linux/amd64`, matching the planned VPS. Provision this
server first and leave Production and mobile onboarding for later.

### 2.1 Provision the server

1. Create an OVH VPS-2 instance, Ubuntu Server (latest LTS).
2. Point `test.<domain>` and `api.test.<domain>` DNS records at its IP.
3. SSH in and install Docker Engine + the Compose plugin (v2.24.4 or newer)
   ([official install steps](https://docs.docker.com/engine/install/ubuntu/)).
   Install `curl`, `jq` and `util-linux` on the host as well.
4. Create a dedicated SSH deployment user (the commands below use `deploy`),
   grant it Docker access and create the persistent data and release directories (§4):

   ```sh
   sudo adduser --disabled-password --gecos '' deploy
   sudo usermod -aG docker deploy
   sudo mkdir -p /data/postgres /data/uploads /data/backups /data/catalogue
   sudo install -d -o deploy -g deploy -m 750 /opt/vehicles-marketplace /opt/vehicles-marketplace/releases
   ```

5. Create `/opt/vehicles-marketplace/.env` as the deployment user (mode `600` — see
   [`.env.example`](../.env.example)) with Test's real values:
   `APP_ENV=test`, `NODE_ENV=production`, its own `AUTH_SECRET` and database credentials,
   `APP_URL=https://test.<domain>`, `API_URL=https://api.test.<domain>`,
   `PUBLIC_UPLOAD_URL=https://api.test.<domain>/uploads`, `UPLOAD_ROOT=/data/uploads`,
   non-empty `SWAGGER_USER`/`SWAGGER_PASSWORD`,
   `DATABASE_URL`/`REDIS_URL` pointed at the `postgres`/`redis` service
   names, and Test/sandbox values for `SMTP_*`/`AI_API_KEY`/`DVLA_API_KEY`
   where the providers that own those keys (Plans 07, 24, 14, 10) support a
   sandbox mode (§2.1a below covers `SMTP_*`/Google specifically). Create and
   edit this file directly on the VPS. GitHub Actions uploads release
   configuration and references the existing server file.
6. Authorize a dedicated SSH key for the deployment user. Record the host's
   SSH public host key in known_hosts format for GitHub. Verify its fingerprint
   from the server console before trusting it. Allow inbound HTTPS/HTTP and SSH.

The server needs no source checkout or long-lived registry token. The workflow
uploads the selected commit's Compose files and Caddyfile into
`/opt/vehicles-marketplace/releases/<sha>`, uses the Actions `GITHUB_TOKEN` for
GHCR pulls during deployment and keeps the Compose project name fixed at
`vehicles-marketplace` so releases reuse the same services and data.

### 2.1a Email (SMTP) and Google OAuth setup (Plan 07)

Both are prep-only in this repo today — the code path exists and is
exercised (registration/reset-password work by having `EmailService` log
the email instead of sending it; "Continue with Google" is wired but
surfaces a toast) but no real credentials are configured yet. Steps for
when they're ready, on any environment (Local's `.env.local`, or this
host's `.env`):

- **SMTP**: pick a provider/relay (a real mailbox, or a transactional-email
  provider's SMTP endpoint) and create credentials, then set `SMTP_HOST`,
  `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`, and `EMAIL_FROM`
  (a real sending address on that domain) — see `.env.example`'s comment on
  these vars. No code change needed; `EmailService`
  (`apps/api/src/modules/auth/email/email.service.ts`) starts sending for
  real as soon as `SMTP_HOST` is non-empty.
- **Google OAuth**: in the [Google Cloud
  Console](https://console.cloud.google.com/) → APIs & Services →
  Credentials → Create Credentials → OAuth client ID → "Web application".
  Authorized redirect URI: `<API_URL>/api/v1/auth/callback/google` (Local:
  `http://localhost:3001/api/v1/auth/callback/google`; Test/Production: the
  same path on that environment's real `api.<domain>`). Set
  `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` to the generated values — the
  `google` social provider (`apps/api/src/modules/auth/auth-instance.ts`)
  registers itself automatically once both are set, no code change needed.

### 2.1b DVLA Vehicle Enquiry Service setup (Plan 10)

Also prep-only today — the sell flow's registration lookup works end to end
against a fixture-backed fake client (`VehicleLookupModule`'s `DvlaClient`
provider), so nothing is blocked on this. Steps for when a real key exists:

1. Apply for DVLA Vehicle Enquiry Service (VES) API access at
   [driver-vehicle-licensing.api.gov.uk](https://developer-portal.driver-vehicle-licensing.api.gov.uk/)
   — this requires a legitimate UK business use case (per §3's "Access
   scope" decision, this endpoint is only ever reachable from an
   authenticated, verified-email seller starting a listing, never a public
   "look up any registration" tool, which is exactly the use DVLA's terms
   expect). Approval is not instant — track it as a lead-time item, not a
   same-day setup step.
2. DVLA issues separate keys per environment tier (a UAT/sandbox key before
   production access is granted). Set `DVLA_API_KEY` (and `DVLA_API_BASE_URL`
   if the sandbox host differs from the production one) in Test's `.env`
   with the sandbox key first; repeat with the production key in
   Production's `.env` once granted.
3. No code change needed either way: `VehicleLookupModule`'s provider
   (`apps/api/src/modules/vehicle-lookup/dvla/dvla-client.factory.ts`)
   switches from the fake client to `DvlaHttpClient` automatically as soon
   as `DVLA_API_KEY` is non-empty.

### 2.2 Configure GitHub

In the repository's **Settings → Environments**, create `test`. Restrict its
deployment branches to `main` and leave approval disabled for continuous
development. For private repositories, environment secrets require a supported
GitHub plan. See [environment availability](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).

| Type                 | Name              | Value                                  |
| -------------------- | ----------------- | -------------------------------------- |
| Environment variable | `DEPLOY_HOST`     | VPS hostname or IPv4 address           |
| Environment variable | `DEPLOY_USER`     | SSH deployment user, e.g. `deploy`     |
| Environment secret   | `SSH_PRIVATE_KEY` | Private half of the dedicated SSH key  |
| Environment secret   | `SSH_KNOWN_HOSTS` | Verified known_hosts entry for the VPS |

Use these environment-specific names for Production later as well. The default
GitHub token publishes the GHCR packages and reads them during deployment.
The package names are `ghcr.io/<owner>/<repo>/web`, `/api` and `/worker`.
Keep repository Actions access enabled for all three packages and retain
previous SHA-tagged versions for rollback.

In **Settings → Rules → Rulesets** (or branch protection rules), protect
`main`, require pull requests and require the `CI / ci` status check (select
the `ci` job reported by the CI workflow after its first run). Apply the rule
to the repository owner too. Set required PR approvals to zero while working
alone. The PR job runs the install, lint, typecheck, build, database migration,
application tests, generated-client check, workflow lint and deployment gate tests.
See [GitHub's required status checks documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).

### 2.3 Deploy and monitor

Merge a PR into `main`. The CI workflow builds the web, API and worker
images once, pushes the full SHA tags to GHCR and invokes the Test deployment.
A rerun reuses already-published SHA tags. The deployment steps are:

1. Pull the three requested images and start healthy Postgres and Redis.
2. Run `pnpm db:migrate:deploy` in a one-off container from the new API image.
   A migration failure stops deployment before replacement app services start.
3. Start web, API, worker and Caddy using the pulled images.
4. Poll the public `API_URL/api/v1/health` until it returns a healthy JSON
   response. Confirm all three app containers are running the chosen tag.

An unhealthy deployment fails the Actions run. Enable GitHub Actions failure
notifications for this repository so failures reach the owner. The server's
`/opt/vehicles-marketplace/current-sha` records the last healthy deployment.

The migration runs as a one-off `api` container rather than from the bare
host: `postgres` isn't published to the host on Test/Production (no
`ports:` entry — see `docker-compose.yml`), only reachable by its service
name from inside the Compose network, and the `api` image already has the
repo, `pnpm`, and this host's `.env` (via `env_file`) available. Never run
`db:migrate:dev` here — it's Local-only (§1).

Caddy provisions its own HTTPS certificate automatically once DNS points at
the server. Re-run a failed CI workflow after resolving its failure. Routine
redeployments flow through `main`. Keep migrations compatible with the
previous release's running code during the migration and restart window.

## 3. Production

Production provisioning is deferred while the hosted development environment
is validated. When ready, provision Production using §2 with these changes:

1. Point `<domain>`/`api.<domain>` DNS at the Production server (a
   **separate** OVH VPS-2 instance — see §5 on server sizing — from Test),
   set `APP_ENV=production`, and set its HTTPS `APP_URL` and `API_URL`.
2. `.env` on this host gets Production's own strong secrets and live
   provider credentials (real email, real AI key, real DVLA key) — never
   copy Test's or Local's values here, and never point this environment's
   `DATABASE_URL`/`REDIS_URL`/`UPLOAD_ROOT` at Test's or Local's data.
3. Create the GitHub `production` environment with its own SSH variables and
   secrets (same names as §2.2). Restrict deployment branches to `main`.
   Under **Required reviewers**, add the repository owner (`patrykfreyd`).
   Leave **Prevent self-review** disabled while there is only one reviewer
   and disable administrator bypass of protection rules. After verifying the
   approval rule, set the environment variable `PRODUCTION_DEPLOY_ENABLED=true`.
   GitHub's [environment protection availability](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#required-reviewers)
   depends on the repository visibility and account plan. Required reviewers
   for private repositories require an eligible GitHub Enterprise plan.

Before the first real Production deploy, also read Plan 36 (Backup &
Disaster Recovery) — this plan only reserves `/data/backups` as a local
staging directory (§4); the off-site sync job itself is Plan 36's.

### 3.1 Promote a release

In **Actions → Promote Production → Run workflow**, select `main` and enter
the full commit SHA from a successful Test CI run. The workflow verifies the
successful Test deployment, then waits for approval on the `production`
environment. Review and approve the deployment in GitHub Actions. It pulls
the same SHA-tagged images, runs migrations and performs the health gate.

### 3.2 Roll back Test or Production

Select a previous known-good full SHA from the successful deployment history.
In **Actions → Rollback deployment → Run workflow**, select `main`, choose
`test` or `production` and enter that SHA. Production rollback uses the same
reviewer gate. The workflow pulls the previous tagged images and release
configuration, restarts services and checks health. Migrations are skipped
on rollback, so the previous release must be compatible with the current
database schema. Any schema recovery requires a separate manual procedure.

The same Compose project and `/data` directories remain in use. The accepted
V1 deployment downtime is the brief container restart window.

## 4. Data layout

Every deployed host (Test, Production — **not** Local, which uses a
project-relative `.data/` directory instead) has this tree under `/data`,
each path **bind-mounted explicitly** — never left as an anonymous Docker
volume, since anonymous volumes don't survive a container/host replace in
any obvious, recoverable way:

```text
/data/
├── postgres/      # Postgres data directory — mounted into the `postgres` service
├── uploads/       # StorageService local files: listings/<id>/{original,large,medium,thumbnail}
│                  # (mounted into both `api` and `worker`, since the worker
│                  #  does the image-processing writes — Plan 12)
├── backups/       # local staging before off-site sync (Plan 36 owns the sync job)
└── catalogue/     # working directory for catalogue import runs, if needed on-host
```

`backups/` and `catalogue/` aren't bind-mounted into any service by this
plan — they're reserved directories that Plan 36 (backups) and Plan 09
(catalogue import tooling) will wire up when they land.

## 5. Server sizing

| Environment | Spec                                                                                         | Notes                                                                                                                                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test        | OVH VPS-2 (smaller tier acceptable)                                                          | Doesn't need to match Production's headroom                                                                                                                                                                                  |
| Production  | OVH VPS-2 to start, per the low-cost stack doc's 4 vCPU / 8 GB RAM / 100–200 GB SSD guidance | Web, API, Postgres, Redis, and the worker all share this one box (§2 of the plan) — resize/upgrade the VPS tier if it's undersized once real traffic shows up, rather than pre-provisioning for scale that doesn't exist yet |

## 6. Vehicle detail integrations (Plan 15)

During initial deployment, register for the [DVSA MOT History API](https://documentation.history.mot.api.gov.uk/mot-history-api/register/).
This registration is separate from DVLA VES. Set `DVSA_API_KEY`,
`DVSA_CLIENT_ID`, `DVSA_CLIENT_SECRET`, `DVSA_TOKEN_URL` and `DVSA_SCOPE`
from the issued credentials in the API/worker environment. The client uses
[OAuth client credentials and both required request headers](https://documentation.history.mot.api.gov.uk/mot-history-api/authentication/),
caches access tokens until shortly before expiry, and bounds HTTP requests to 10 seconds.
The base URL defaults to `https://history.mot.api.gov.uk`.

Set `OPENAI_API_KEY` and optionally `OPENAI_DETAIL_MODEL` (default
`gpt-4o-mini`). No credentials are committed. Without credentials, Local/Test
uses deterministic AI facts and fixture MOT data. Production leaves summaries
and MOT unavailable and returns a friendly 503 for generative AI questions;
it never fabricates production MOT records. Service-history answers are
deterministic and remain available from the listing's recorded field.

Run `pnpm db:migrate:deploy` before starting the updated API and worker.
The `vehicle-detail` BullMQ queue generates summaries on publication and
meaningful edits. Its 15-minute reconciliation job recovers missed enqueue
attempts and detects catalogue/AI-equipment changes. MOT jobs refresh at most
once per 24 hours, preserving previous history on provider failures. Keep the
worker running and monitor failed jobs. New summaries become visible within
the detail cache's 60-second TTL. Changes to listing visibility are checked
before cache access. Only registered users with verified email may call Ask AI,
with an atomic rolling limit of 30 questions per user per listing per hour.

Smoke-test a published listing after configuring the providers: confirm MOT
test dates/readings, a saved AI summary, a general engine question, and a
service-history answer matching the seller's recorded field. Live credential
validation is the remaining deployment check; fixture and HTTP-contract tests
do not authenticate against the live providers.

## 7. Never do this

- Never point Local or Test's `DATABASE_URL`, `REDIS_URL`, or `UPLOAD_ROOT`
  at Production's.
- Never commit a real `.env`/`.env.local` — both are gitignored; only
  `.env.example` is committed, and only with placeholder values.
- Never copy Production data into Local or Test for debugging without
  removing/anonymizing personally identifiable information first.
- Never hand-edit the Production database schema outside a Prisma
  migration, except genuine emergency recovery.

## 8. Mobile EAS Build and Submit

Mobile onboarding is deferred while Test web/API development is the priority.
When ready:

1. Create the Expo project and link `apps/mobile` using `eas init` from that
   directory. Commit the project ID, final iOS bundle identifier and Android
   package name in `app.json`, together with the release version.
2. Provision the Apple Developer and Google Play developer accounts and
   create the corresponding store app records. Configure build signing and
   submission credentials with EAS. Populate `ascAppId` in the iOS submit
   profile if needed, and complete the Google Play first-upload prerequisite.
3. Configure `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_EAS_PROJECT_ID` in the
   EAS `preview` and `production` environments. Preview builds use the Test
   API URL, store builds use the Production API URL.
4. Run an interactive EAS build for each target platform from `apps/mobile`
   to finish account-specific setup. See [Expo's CI prerequisites](https://docs.expo.dev/build/building-on-ci/)
   and [submission setup](https://docs.expo.dev/submit/eas-json/).
5. Create a GitHub `mobile` environment with the `EXPO_TOKEN` secret for the
   Expo account. Keep store credentials in EAS.

Use **Actions → Mobile EAS release → Run workflow** and choose `android`,
`ios` or `all`. With `submit` disabled, the workflow builds an internal
preview using `apps/mobile/eas.json`. Enable `submit` when the store accounts
are ready. EAS builds using the Production profile and automatically submits
the resulting binaries. Android submission creates a draft in the production
track and iOS submission uploads the build to App Store Connect. Complete the
store review and release steps in their respective consoles.
