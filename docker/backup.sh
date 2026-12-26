#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/data/backups
export RESTIC_REPOSITORY=$root/repository
export RESTIC_PASSWORD_FILE=/etc/vehicles-backup.key

alert() {
  echo "$1" >&2
  logger -p user.err -t vehicles-backup -- "$1"
  exit 1
}

case ${1:-backup} in
  check)
    # Independent hourly watchdog, including when cron skipped the nightly job.
    last=$(stat -c %Y "$root/last-success" 2>/dev/null || echo 0)
    age=$(( $(date +%s) - last ))
    if (( age < 0 || age > 27 * 3600 )); then
      alert "No successful marketplace backup in the last 27 hours"
    fi
    if [[ ! -s $root/drill-log ]] || [[ $(date -r "$root/drill-log" +%Y-Q%q) != "$(date +%Y-Q%q)" ]]; then
      alert "System admin restore drill due this quarter"
    fi
    exit 0
    ;;
  backup) ;;
  *) exit 2 ;;
esac

trap 'alert "Marketplace backup failed at line $LINENO"' ERR
mkdir -p "$root/postgres"
exec 9>"$root/backup.lock"
flock -n 9
dump=$root/postgres/database.dump
trap 'rm -f -- "$dump"' EXIT

test -d /data/uploads
container=$(docker ps -q --filter label=com.docker.compose.project=vehicles-marketplace \
  --filter label=com.docker.compose.service=postgres)
test -n "$container"
docker exec "$container" sh -ec 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  > "$dump"

# Stable paths and host keep all nights in one retention group.
restic backup --host marketplace --tag production "$dump" /data/uploads
restic forget --host marketplace --tag production \
  --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
touch "$root/last-success"
