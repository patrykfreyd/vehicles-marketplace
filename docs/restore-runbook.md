# Local backups and disaster recovery

The System admin owns installation, failure response and quarterly restore
sign-off. Nightly snapshots cover PostgreSQL and all uploads. Redis starts
empty. A missed night increases the recovery gap beyond 24 hours. Losing
the host can destroy both live data and backups. Local alerts also depend
on the host staying online.

## Install on the Linux Production host

Use a root shell from the checkout after deploying the
`vehicles-marketplace` Compose project. Verify the API and worker use
`UPLOAD_ROOT=/data/uploads` and the database selected by `POSTGRES_DB`.
Install restic (tested with 0.18), Docker, util-linux, openssl and cron.
Run the key generation and repository initialization once on a fresh host.
Keep a separate recovery copy of the key under System admin control.
Application credentials including OPENAI_API_KEY stay in the existing
environment file. Keep the restic key outside the application.

```bash
umask 077
install -d -m 700 /data/backups
export RESTIC_REPOSITORY=/data/backups/repository
export RESTIC_PASSWORD_FILE=/etc/vehicles-backup.key
test ! -e "$RESTIC_PASSWORD_FILE" && openssl rand -hex 32 > "$RESTIC_PASSWORD_FILE"
restic init
install -m 700 docker/backup.sh /usr/local/sbin/vehicles-backup
vehicles-backup backup
restic snapshots
```

Install the following as root-owned mode 0644 in
`/etc/cron.d/vehicles-backup` and enable cron. Reinstall the script on
changes. Times follow the host clock.

```cron
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
15 2 * * * root /usr/local/sbin/vehicles-backup backup
10 * * * * root /usr/local/sbin/vehicles-backup check
```

Review `journalctl -t vehicles-backup` daily. Errors also go to cron
stderr. The hourly check reports missing or older-than-27-hour success
markers and quarterly drills awaiting sign-off. Check free space, Docker
and key access on failure, rerun the job and inspect `restic snapshots`.
Allow space for an unencrypted temporary dump, pruning and a full restore.
Restic retains 7 daily, 4 weekly and 6 monthly snapshots with overlap.

## Restore and quarterly drill

1. Use an isolated scratch host with fresh Postgres 17 and Redis, the
   release matching the snapshot and disposable secrets. Disable external
   traffic, email, payments and workers. For disaster recovery provision
   a fresh replacement per the deployment runbook. Keep writers stopped.
   Mount the surviving repository and supply the recovery key via the two
   exports above. Pick one complete snapshot before the incident.

   ```bash
   restic snapshots --host marketplace --tag production
   read -r -p 'Snapshot ID: ' snapshot
   scratch=$(mktemp -d /data/backups/restore.XXXXXXXX)
   restic restore "$snapshot" --verify --target "$scratch"
   ```

2. Set `pg` to the **fresh** Postgres container name and `media` to a new
   empty uploads directory on that host. Confirm the target before running.

   ```bash
   docker exec -i "${pg:?}" sh -ec 'pg_restore --exit-on-error --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$scratch/data/backups/postgres/database.dump"
   cp -a "$scratch/data/uploads/." "${media:?}/"
   docker exec "$pg" sh -ec 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) FROM makes"'
   ```

3. Compare recent listings and upload paths with known records. Bind the
   recovered media at /data/uploads with API and worker access. Set
   DATABASE_URL to the recovered database, REDIS_URL to fresh Redis,
   UPLOAD_ROOT to /data/uploads and PUBLIC_UPLOAD_URL to the scratch API
   origin plus /uploads. Start the API and web with the recovered release.
   Verify `curl -fsS "$API_URL/api/v1/health" | jq -e '.status == "ok"'`
   and fetch a known image under /uploads, comparing its bytes with the
   restored file.
4. For live recovery resume workers, check Caddy and update DNS if needed.
   For drills destroy scratch data and credentials. After a successful
   drill append date, operator, snapshot, data and HTTP checks, issues,
   fixes and System admin approval to /data/backups/drill-log on the
   backup host. Repeat every calendar quarter. Record failures separately
   and repeat after fixing the procedure.

## Initial development drill

2026-12-26, Codex, snapshot 4b8b4d36. Restic verified both files.
PostgreSQL 17 restored the migrated fixture schema and Example Motors
row. The local Plan 35 API returned HTTP 200 with healthy Postgres and
Redis and served the 68-byte test PNG over HTTP 200. The scratch test
used a shell adapter for Docker discovery and exec inside the source
container and transferred files via Docker copy. A separate 19-snapshot
fixture retained 14 snapshots across the three periods. A missing key
and a 28-hour-old marker produced failures on stderr. Production cron,
journal delivery, real data and System admin sign-off remain pending.
