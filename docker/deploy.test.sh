#!/usr/bin/env bash
# Exercise deployment ordering and failure handling without a registry or VPS.
set -euo pipefail

temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
sha=0123456789abcdef0123456789abcdef01234567
root="$temp/installation"
release="$root/releases/$sha"
mkdir -p "$release/docker" "$temp/bin"
cp "$(dirname "$0")/deploy.sh" "$release/docker/deploy.sh"
touch "$root/.env"

export COMMAND_LOG="$temp/commands"
export PATH="$temp/bin:$PATH"

cat > "$temp/bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "$COMMAND_LOG"
if [[ $1 == login ]]; then
  cat >/dev/null
elif [[ $1 == inspect ]]; then
  printf '%s/%s:%s running\n' "$IMAGE_PREFIX" "${@: -1}" "$IMAGE_TAG"
elif [[ $1 == compose ]]; then
  shift
  while [[ $1 == -* ]]; do shift 2; done
  case $1 in
    config)
      echo '{"services":{"api":{"environment":{"APP_ENV":"test","APP_URL":"https://test.example.com","API_URL":"https://api.test.example.com"}}}}'
      ;;
    pull|up) ;;
    run) [[ ${MIGRATION_FAIL:-0} != 1 ]] ;;
    ps) if [[ ${2:-} == -q ]]; then echo "$3"; fi ;;
    *) exit 1 ;;
  esac
else
  exit 1
fi
EOF

cat > "$temp/bin/curl" <<'EOF'
#!/usr/bin/env bash
if [[ ${HEALTH_FAIL:-0} == 1 ]]; then exit 22; fi
echo '{"status":"ok"}'
EOF

cat > "$temp/bin/sleep" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$temp/bin/"*

run_deploy() {
  : > "$COMMAND_LOG"
  printf '%s' fixture-token | bash "$release/docker/deploy.sh" test "$sha" ghcr.io/example/repo "$1" owner
}

if MIGRATION_FAIL=1 run_deploy deploy; then
  echo 'Expected the migration failure to stop deployment' >&2
  exit 1
fi
grep -q 'db:migrate:deploy' "$COMMAND_LOG"
if grep -q 'up -d --no-build --pull missing' "$COMMAND_LOG"; then
  echo 'Application services started despite a failed migration' >&2
  exit 1
fi
[[ ! -e "$root/current-sha" ]]

run_deploy deploy
migration_line=$(grep -n 'db:migrate:deploy' "$COMMAND_LOG" | cut -d: -f1)
startup_line=$(grep -n 'up -d --no-build --pull missing' "$COMMAND_LOG" | cut -d: -f1)
[[ $migration_line -lt $startup_line ]]
[[ $(cat "$root/current-sha") == "$sha" ]]

run_deploy rollback
if grep -q 'db:migrate:deploy' "$COMMAND_LOG"; then
  echo 'Rollback unexpectedly ran migrations' >&2
  exit 1
fi
grep -q 'pull web api worker' "$COMMAND_LOG"
[[ $(cat "$root/current-sha") == "$sha" ]]

printf '%s\n' previous-sha > "$root/current-sha"
if HEALTH_FAIL=1 run_deploy deploy; then
  echo 'Expected unhealthy deployment to fail' >&2
  exit 1
fi
[[ $(cat "$root/current-sha") == previous-sha ]]

echo 'Deployment ordering, rollback and failure gates passed.'
