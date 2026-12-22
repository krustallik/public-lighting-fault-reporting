#!/usr/bin/env bash
# Prepares a server for automatic releases. Run once as root: prepare-server.sh <deploy public key file>
set -euo pipefail
key="$(cat "${1:?Usage: prepare-server.sh <deploy public key file>}")"
[[ "$key" == ssh-ed25519\ * && "$key" != *$'\n'* ]] || { echo "Expected one ssh-ed25519 public key." >&2; exit 2; }
repository="${REPOSITORY:-https://github.com/krustallik/public-lighting-fault-reporting.git}"
source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
root=/srv/lighting
user=lighting-deploy

install -d -m 700 "$root"
[[ -d "$root/app/.git" ]] || git clone --quiet "$repository" "$root/app"
install -m 755 "$source_dir/scripts/deploy/server-deploy.sh" /usr/local/sbin/lighting-deploy

if [[ ! -e "$root/.env" ]]; then
  secret() { openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'; }
  umask 077
  while IFS= read -r line; do
    case "$line" in
      DB_*PASSWORD=|JWT_SECRET=) echo "$line$(secret)" ;;
      *) echo "$line" ;;
    esac
  done < <(tr -d '\r' < "$source_dir/.env.production.example") > "$root/.env" # a copy from Windows has CRLF
fi

# The key can do one thing: release a commit of master. The commit id arrives as the SSH command.
id "$user" >/dev/null 2>&1 || useradd --system --create-home --shell /bin/sh "$user"
printf '%s ALL=(root) NOPASSWD: /usr/local/sbin/lighting-deploy\n' "$user" > /etc/sudoers.d/lighting-deploy
chmod 440 /etc/sudoers.d/lighting-deploy
visudo -cq
install -d -m 700 -o "$user" -g "$user" "/home/$user/.ssh"
printf 'restrict,command="sudo /usr/local/sbin/lighting-deploy \\"$SSH_ORIGINAL_COMMAND\\"" %s\n' "$key" \
  > "/home/$user/.ssh/authorized_keys"
chown "$user:$user" "/home/$user/.ssh/authorized_keys"
chmod 600 "/home/$user/.ssh/authorized_keys"
echo "Prepared. Now set the host names and PROXY_NETWORK in $root/.env."
