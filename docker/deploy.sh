#!/usr/bin/env bash
# Run on the target VPS, from a release directory uploaded by Actions.
set -euo pipefail

environment=$1
sha=$2
image_prefix=$3
mode=$4
registry_user=$5

[[ $environment =~ ^(test|production)$ ]]
[[ $sha =~ ^[0-9a-f]{40}$ ]]
[[ $image_prefix =~ ^ghcr\.io/[a-z0-9._-]+/[a-z0-9._-]+$ ]]
[[ $mode =~ ^(deploy|rollback)$ ]]

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)
release="$root/releases/$sha"
cd "$release"

# One deployment at a time, even if invoked outside GitHub Actions.
exec 9>"$root/deploy.lock"
flock -w 600 9
ln -sfn "$root/.env" .env

export IMAGE_PREFIX="$image_prefix" IMAGE_TAG="$sha"
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -rf -- "$DOCKER_CONFIG"' EXIT
docker login ghcr.io --username "$registry_user" --password-stdin

compose=(docker compose --project-name vehicles-marketplace --env-file .env
  -f docker-compose.yml -f "docker-compose.$environment.yml" -f docker-compose.registry.yml)

# Compose reads the server's .env without executing it as shell code.
config=$("${compose[@]}" config --format json)
actual_environment=$(jq -er '.services.api.environment.APP_ENV' <<< "$config")
app_url=$(jq -er '.services.api.environment.APP_URL' <<< "$config")
api_url=$(jq -er '.services.api.environment.API_URL' <<< "$config")
unset config
if [[ $actual_environment != "$environment" || $app_url != https://* || $api_url != https://* ]]; then
  echo "Host .env must specify APP_ENV=$environment and HTTPS APP_URL/API_URL" >&2
  exit 1
fi

echo "Pulling application images for $sha"
"${compose[@]}" pull web api worker
"${compose[@]}" up -d --no-build --wait --wait-timeout 120 postgres redis

if [[ $mode == deploy ]]; then
  echo "Applying database migrations from $sha"
  # A failed migration exits before any replacement application service starts.
  "${compose[@]}" run --rm --no-deps --pull never api pnpm db:migrate:deploy
fi

echo "Starting application services for $sha"
"${compose[@]}" up -d --no-build --pull missing --wait --wait-timeout 120

echo "Checking ${api_url%/}/api/v1/health"
for attempt in {1..30}; do
  if curl --fail --silent --show-error --max-time 10 "${api_url%/}/api/v1/health" | jq -e '.status == "ok"' >/dev/null; then
    # Confirm all three application services are still running the selected tag.
    for service in web api worker; do
      container=$("${compose[@]}" ps -q "$service")
      [[ -n $container ]]
      [[ $(docker inspect --format '{{.Config.Image}} {{.State.Status}}' "$container") == "$IMAGE_PREFIX/$service:$sha running" ]]
    done
    printf '%s\n' "$sha" > "$root/current-sha.tmp"
    mv "$root/current-sha.tmp" "$root/current-sha"
    echo "Healthy $environment deployment: $sha"
    exit 0
  fi
  sleep 5
done

echo "Health check failed for $environment deployment $sha" >&2
"${compose[@]}" ps >&2
exit 1
