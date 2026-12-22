#!/usr/bin/env bash
# Builds and starts the version checked out in this directory. Usage: release.sh <env file>
set -euo pipefail
env_file="$(realpath "${1:?Usage: release.sh <env file>}")"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

compose() { docker compose --env-file "$env_file" -f docker-compose.production.yml "$@"; }

compose build
compose up -d --wait db
compose run --rm migrations
compose exec -T db sh -c \
  'psql -v ON_ERROR_STOP=1 -q -U postgres -d "$POSTGRES_DB" -f /production-sql/grant-application-roles.sql'
compose up -d --wait --remove-orphans backend web
docker image prune -f --filter label=org.public-lighting.application >/dev/null
echo "Running: $(git rev-parse --short HEAD)"
