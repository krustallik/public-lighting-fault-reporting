#!/usr/bin/env bash
# Installed on the server as the only command the GitHub deploy key can run (see docs/deployment.md).
# Takes one commit of master, releases it, and goes back to the previous one if it does not start.
set -euo pipefail
root=/srv/lighting
commit="${1:-}"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full commit id." >&2; exit 2; }

exec 9>"$root/deploy.lock"
flock -w 600 9 || { echo "Another deployment is still running." >&2; exit 1; }

cd "$root/app"
git fetch --quiet origin master
git merge-base --is-ancestor "$commit" origin/master || { echo "This commit is not on master." >&2; exit 2; }
previous="$(cat "$root/released" 2>/dev/null || true)"

release() { git checkout --quiet --force --detach "$1" && scripts/deploy/release.sh "$root/.env"; }

if release "$commit"; then
  echo "$commit" > "$root/released"
  exit 0
fi
echo "The new version did not start." >&2
if [[ -n "$previous" ]]; then
  release "$previous" && echo "The previous version $previous is running again." >&2
fi
exit 1
