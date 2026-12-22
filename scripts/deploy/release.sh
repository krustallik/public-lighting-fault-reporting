#!/usr/bin/env bash
# Builds and starts the version checked out in this directory. Usage: release.sh <env file>
# If the new version does not start after changing the structure of the database, the database goes back too.
set -euo pipefail
env_file="$(realpath "${1:?Usage: release.sh <env file>}")"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP_VERSION="$(git rev-parse HEAD)"
export APP_VERSION

compose() { docker compose --env-file "$env_file" -f docker-compose.production.yml "$@"; }
as_database_admin() { compose exec -T db sh -c "psql -v ON_ERROR_STOP=1 -qAt -U postgres -d \"\$POSTGRES_DB\" $1"; }
applied_migrations() {
  if [[ "$(as_database_admin "-c \"SELECT to_regclass('schema_migrations')\"")" ]]; then
    as_database_admin "-c 'SELECT count(*) FROM schema_migrations'"
  else
    echo 0
  fi
}

backup=""
migrations_before=0
undo_migrations() {
  local status=$?
  if [[ $status -ne 0 && -n "$backup" && "$(applied_migrations)" != "$migrations_before" ]]; then
    echo "Returning the database to $backup." >&2
    compose stop backend
    compose run --rm backup restore "$backup" >&2
  fi
}
trap undo_migrations EXIT

compose build
compose up -d --wait db
migrations_before="$(applied_migrations)"
if [[ "$migrations_before" != 0 ]]; then
  running="$(cat "$(dirname "$env_file")/released" 2>/dev/null || echo "$APP_VERSION")"
  backup="$(compose run --rm -T -e APP_VERSION="$running" backup copy before-update | tail -n 1)"
  echo "Copy of the database: $backup"
fi
as_database_admin "-f /production-sql/after-image-update.sql"
compose run --rm migrations
as_database_admin "-f /production-sql/grant-application-roles.sql"
compose up -d --wait --remove-orphans backend web
compose up -d backup
docker image prune -f --filter label=org.public-lighting.application >/dev/null
echo "Running: $(git rev-parse --short HEAD)"
