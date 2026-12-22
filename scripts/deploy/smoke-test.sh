#!/usr/bin/env bash
# Releases into a throwaway stack with generated passwords and checks that both sites answer. Removes it at the end.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
name=lighting-smoke
env_file="$(mktemp)"
compose() { docker compose --env-file "$env_file" -f docker-compose.production.yml "$@"; }
cleanup() {
  status=$?
  if [[ $status -ne 0 ]]; then compose logs --tail 60 || true; fi
  compose --profile tools down -v >/dev/null 2>&1 || true
  docker network rm "$name-proxy" >/dev/null 2>&1 || true
  rm -f "$env_file"
}
trap cleanup EXIT

secret() { openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'; }
sed -e "s/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=$name/" -e "s/^PROXY_NETWORK=.*/PROXY_NETWORK=$name-proxy/" \
  -e 's/172\.30\.0\./172.30.199./' .env.production.example | while IFS= read -r line; do
  case "$line" in
    DB_*PASSWORD=|JWT_SECRET=) echo "$line$(secret)" ;;
    *) echo "$line" ;;
  esac
done > "$env_file"
source "$env_file"

docker network create "$name-proxy" >/dev/null
scripts/deploy/release.sh "$env_file"

# As the reverse proxy would: from its network, by host name.
expect() {
  local wanted="$1" host="$2" path="$3" got
  got="$(compose exec -T web curl -s -w '\n%{http_code}' -H "Host: $host" -H "Cookie: ${cookie:-}" "http://$name-web:8080$path" | tail -n 1)"
  echo "$got $host$path"
  [[ "$got" == "$wanted" ]] || { echo "Expected $wanted." >&2; exit 1; }
}
expect 200 "$PUBLIC_HOST" /map
expect 200 "$PUBLIC_HOST" /api/light-points
expect 403 "$PUBLIC_HOST" /api/admin/street-lights
expect 200 "$ADMIN_HOST" /login
expect 401 "$ADMIN_HOST" /api/admin/street-lights
expect 403 "$ADMIN_HOST" /api/light-points
expect 404 unknown.example /

echo "Closed: only a browser that opened the link gets in."
ENV_FILE="$env_file" scripts/deploy/access-link.sh on >/dev/null
key="$(sed -n 's/^ACCESS_KEY=//p' "$env_file")"
for host in "$PUBLIC_HOST" "$ADMIN_HOST"; do
  expect 404 "$host" /
  expect 404 "$host" /api/health
  expect 404 "$host" /vstup/
  expect 404 "$host" "/vstup/${key}0"
  cookie="access=${key%?}" expect 404 "$host" /
  expect 302 "$host" "/vstup/$key"
  cookie="access=$key" expect 200 "$host" /
done
ENV_FILE="$env_file" scripts/deploy/access-link.sh off
cookie="access=$key" expect 200 "$PUBLIC_HOST" /
expect 200 "$ADMIN_HOST" /
