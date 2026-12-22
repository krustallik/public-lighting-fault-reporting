#!/bin/bash
# Runs in the backup container. The files are complete copies of the database in /backups:
#   <reason>-<time in UTC>-<version of the application that was running>.dump
set -euo pipefail
umask 077
cd /backups

case "${1:-}" in
  # Every ten minutes: is the last daily copy a day old?
  daily)
    while true; do
      if [[ -z "$(find . -maxdepth 1 -name 'daily-*.dump' -mmin -1430)" ]]; then
        "$0" copy daily || echo "The daily copy failed; trying again in ten minutes." >&2
      fi
      sleep 600 & wait $!
    done
    ;;

  copy)
    reason="${2:?Usage: backup.sh copy <reason>}"
    name="$reason-$(date -u +%Y-%m-%d-%H%M%S)-${APP_VERSION:0:12}.dump"
    pg_dump --format=custom --file="$name.partial"
    pg_restore --list "$name.partial" > /dev/null
    mv "$name.partial" "$name"
    # Only copies made by this script, and only after a new one succeeded.
    find . -maxdepth 1 -type f \( -name 'daily-*.dump' -o -name 'before-update-*.dump' -o -name 'before-restore-*.dump' \) \
      -mtime "+${BACKUP_DAYS:-30}" -delete
    echo "$name"
    ;;

  # Fills a new database first and swaps it in only when everything was read without an error.
  restore)
    file="${2:?Usage: backup.sh restore <file>}"
    export db="$PGDATABASE" PGDATABASE=postgres
    psql -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS ${db}_restored" -c "CREATE DATABASE ${db}_restored TEMPLATE template0"
    pg_restore --exit-on-error --dbname="${db}_restored" "$file"
    psql -v ON_ERROR_STOP=1 -q -o /dev/null <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$db';
BEGIN;
ALTER DATABASE $db RENAME TO ${db}_replaced;
ALTER DATABASE ${db}_restored RENAME TO $db;
COMMIT;
DROP DATABASE ${db}_replaced;
SQL
    ;;

  *) echo "Usage: backup.sh daily | copy <reason> | restore <file>" >&2; exit 2 ;;
esac
