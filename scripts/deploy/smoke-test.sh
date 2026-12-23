#!/usr/bin/env bash
# Releases into a throwaway stack with generated passwords and checks that both sites answer. Removes it at the end.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
name=lighting-smoke
work="$(mktemp -d)"
if command -v cygpath >/dev/null; then work="$(cygpath -m "$work")"; fi
env_file="$work/.env"
compose() { docker compose --env-file "$env_file" -f docker-compose.production.yml "$@"; }
cleanup() {
  status=$?
  if [[ $status -ne 0 ]]; then compose logs --tail 60 || true; fi
  compose run --rm -T --entrypoint sh backup -c 'rm -f /backups/*' >/dev/null 2>&1 || true
  compose --profile tools down -v >/dev/null 2>&1 || true
  docker network rm "$name-proxy" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

secret() { openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'; }
sed -e "s/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=$name/" -e "s/^PROXY_NETWORK=.*/PROXY_NETWORK=$name-proxy/" \
  -e 's/172\.30\.0\./172.30.199./' -e "s|^BACKUP_DIR=.*|BACKUP_DIR=$work/backups|" .env.production.example | while IFS= read -r line; do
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
expect 200 "$ADMIN_HOST" /street-lights/5/edit
for host in "$PUBLIC_HOST" "$ADMIN_HOST"; do
  expect 404 "$host" /.env
  expect 404 "$host" /nonsense
  expect 404 "$host" /assets/nonsense.js
done

echo "Search engines get full addresses of the public pages and stay out of the admin."
page() { compose exec -T web curl -s -i -H "Host: $1" "http://$name-web:8080$2"; }
# Reads the whole answer first. A grep in the pipe would leave at the first match and break it: the test would then
# fail at random, or not notice a text that must not be there.
page_has() { local answer; answer="$(page "$1" "$2")"; grep -qi -- "$3" <<< "$answer"; }
for path in / /ako-nahlasit-poruchu /how-to-report-a-fault; do
  page_has "$PUBLIC_HOST" "$path" "rel=\"canonical\" href=\"https://$PUBLIC_HOST$path\""
  page_has "$PUBLIC_HOST" /sitemap.xml "<loc>https://$PUBLIC_HOST$path</loc>"
done
page_has "$PUBLIC_HOST" /robots.txt "Sitemap: https://$PUBLIC_HOST/sitemap.xml"
if page_has "$PUBLIC_HOST" / '^X-Robots-Tag'; then exit 1; fi
page_has "$PUBLIC_HOST" '/report?step=1' '^X-Robots-Tag: noindex'
page_has "$ADMIN_HOST" /login '^X-Robots-Tag: noindex'

echo "The page, its script and the list of lamps are compressed."
script="$(page "$PUBLIC_HOST" /map | sed -n 's|.*src="\(/assets/[^"]*\.js\)".*|\1|p')"
for path in /map "$script" /api/light-points; do
  headers="$(compose exec -T web curl -s -I -H 'Accept-Encoding: gzip' -H "Host: $PUBLIC_HOST" "http://$name-web:8080$path")"
  grep -qi '^Content-Encoding: gzip' <<< "$headers" || { echo "$path is not compressed." >&2; exit 1; }
done

echo "A deleted lamp comes back from the copy made before an update."
sql() { compose exec -T db psql -v ON_ERROR_STOP=1 -qAt -U postgres -d "$DB_NAME" -c "$1"; }
sql "INSERT INTO light_points (inventory_number, geom) VALUES ('SMOKE-1', ST_SetSRID(ST_MakePoint(21.26, 48.72), 4326))"
backups() { compose run --rm -T --entrypoint sh backup -c "cd /backups && $1"; }
backups "touch -d '2 years ago' daily-old.dump lamps-2020-01-01-000000.csv"
copy="$(scripts/deploy/release.sh "$env_file" | sed -n 's/^Copy of the database: //p')"
sql "DELETE FROM light_points"
ENV_FILE="$env_file" scripts/deploy/restore.sh "$copy" < /dev/null
[[ "$(sql "SELECT string_agg(inventory_number, ',') FROM light_points")" == SMOKE-1 ]]
expect 200 "$PUBLIC_HOST" /api/light-points
copies="$(ENV_FILE="$env_file" scripts/deploy/restore.sh)"
for reason in daily before-update before-restore; do grep -q " $reason-.*\.dump" <<< "$copies"; done

echo "The lamps have a copy of their own: one for each change, and no age deletes it."
[[ "$(backups 'ls daily-old.dump lamps-*.csv 2>/dev/null' | wc -l)" == 2 ]]
[[ "$(backups 'tail -n +2 "$(ls lamps-*.csv | tail -n 1)"')" == SMOKE-1,48.72,21.26 ]]
sql "UPDATE light_points SET geom = ST_SetSRID(ST_MakePoint(21.27, 48.73), 4326)"
for _ in {1..30}; do
  [[ "$(backups 'tail -n +2 "$(ls lamps-*.csv | tail -n 1)"')" != SMOKE-1,48.73,21.27 ]] || break
  sleep 1
done
[[ "$(backups 'ls lamps-*.csv' | wc -l)" == 3 ]]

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
