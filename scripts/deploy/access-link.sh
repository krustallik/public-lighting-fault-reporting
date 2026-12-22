#!/usr/bin/env bash
# Closes both sites to everybody who has not opened a secret link, or opens them again.
#   access-link.sh on      a new link; links and browsers from before stop working
#   access-link.sh show    prints the current links
#   access-link.sh off     the sites are open to everybody
set -euo pipefail
env_file="$(realpath "${ENV_FILE:-/srv/lighting/.env}")"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

setting() { sed -n "s/^$1=//p" "$env_file" | tail -n 1; }
save_key() {
  local others
  others="$(grep -v '^ACCESS_KEY=' "$env_file")"
  printf '%s\nACCESS_KEY=%s\n' "$others" "$1" > "$env_file"
  docker compose --env-file "$env_file" -f docker-compose.production.yml up -d --wait --no-deps web
}

case "${1:-}" in
  on) save_key "$(openssl rand -hex 24)" ;;
  off) save_key "" ;;
  show) ;;
  *) echo "Usage: access-link.sh on|show|off" >&2; exit 2 ;;
esac
key="$(setting ACCESS_KEY)"
if [[ -z "$key" ]]; then
  echo "Both sites are open to everybody."
else
  echo "https://$(setting PUBLIC_HOST)/vstup/$key"
  echo "https://$(setting ADMIN_HOST)/vstup/$key"
fi
