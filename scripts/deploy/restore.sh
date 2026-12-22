#!/usr/bin/env bash
# Returns the database to one of its copies. The present state is copied first, so this can be undone the same way.
#   restore.sh                          lists the copies
#   restore.sh <copy>                   the data of that time, the application stays as it is
#   restore.sh <copy> --with-version    the application too goes back to the version that ran then
set -euo pipefail

main() {
  local env_file root file version
  env_file="$(realpath "${ENV_FILE:-/srv/lighting/.env}")"
  root="$(dirname "$env_file")"
  cd "$(dirname "${BASH_SOURCE[0]}")/../.."
  compose() { docker compose --env-file "$env_file" -f docker-compose.production.yml "$@"; }
  APP_VERSION="$(git rev-parse HEAD)"
  export APP_VERSION

  if [[ $# -eq 0 ]]; then
    compose run --rm -T --entrypoint ls backup -lh --time-style=long-iso /backups
    return
  fi
  file="$(basename "$1")"
  version="$(sed -nE 's/.*-([0-9a-f]{12})\.dump$/\1/p' <<< "$file")"
  if [[ "${2:-}" == --with-version ]]; then
    git cat-file -e "$version^{commit}" || { echo "The version of this copy is not known here." >&2; exit 1; }
  fi
  if [[ -t 0 ]]; then
    read -r -p "Everything written after this copy was made will be gone from the site. Type yes: " answer
    [[ "$answer" == yes ]] || exit 1
  fi

  exec 9>"$root/deploy.lock"
  flock -w 600 9 || { echo "A deployment is still running." >&2; exit 1; }
  echo "The present state: $(compose run --rm -T backup copy before-restore | tail -n 1)"
  compose stop backend
  if ! compose run --rm -T backup restore "$file"; then
    compose start backend
    echo "Nothing was changed." >&2
    exit 1
  fi
  if [[ "${2:-}" == --with-version ]]; then
    git checkout --quiet --force --detach "$version"
    git rev-parse HEAD > "$root/released"
  fi
  scripts/deploy/release.sh "$env_file"
}

# In a function, because the checkout above may replace this file while it runs.
main "$@"; exit
