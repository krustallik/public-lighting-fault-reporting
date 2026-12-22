#!/bin/bash
# Runs in the backup container. The files are complete copies of the database in /backups:
#   <reason>-<time in UTC>-<version of the application that was running>.dump
# and the list of lamps after each change, which is never deleted and can be imported in the administration:
#   lamps-<time in UTC>.csv
set -euo pipefail
umask 077
cd /backups

# Writes nothing when there are no lamps or when the newest file already holds the same ones.
copy_lamps() {
  local exists new newest
  exists="$(psql -qAt -c "SELECT to_regclass('public.light_points') IS NOT NULL")" || return 1
  [[ "$exists" == t ]] || return 0
  new="$(mktemp partial-lamps.XXXXXX)" || return 1
  if ! psql -v ON_ERROR_STOP=1 -q -o "$new" <<'SQL'
COPY (
  SELECT inventory_number, ST_Y(geom) AS latitude, ST_X(geom) AS longitude
  FROM light_points ORDER BY inventory_number COLLATE "C"
) TO STDOUT WITH (FORMAT csv, HEADER);
SQL
  then
    rm -f "$new"
    return 1
  fi
  newest="$(find . -maxdepth 1 -name 'lamps-*.csv' | sort | tail -n 1)"
  if [[ "$(wc -l < "$new")" -le 1 ]] || { [[ -n "$newest" ]] && cmp -s "$new" "$newest"; }; then
    rm -f "$new"
  else
    mv "$new" "lamps-$(date -u +%Y-%m-%d-%H%M%S).csv"
  fi
}

case "${1:-}" in
  # Every five seconds: have the lamps changed? Every ten minutes: is the last daily copy a day old?
  watch)
    seen='' copied='' next_daily=0
    while true; do
      # Any added, changed or deleted row changes these numbers, whoever did it. The copy waits until two readings agree,
      # so a long import makes one file and not hundreds.
      lamps="$(psql -qAt -c 'SELECT count(*), sum(xmin::text::bigint) FROM light_points' 2>/dev/null)" || lamps=''
      if [[ -n "$lamps" && "$lamps" == "$seen" && "$lamps" != "$copied" ]]; then
        if copy_lamps; then copied="$lamps"; else echo "The copy of the lamps failed; trying again." >&2; fi
      fi
      seen="$lamps"
      if ((SECONDS >= next_daily)); then
        next_daily=$((SECONDS + 600))
        if [[ -z "$(find . -maxdepth 1 -name 'daily-*.dump' -mmin -1430)" ]]; then
          "$0" copy daily || echo "The daily copy failed; trying again in ten minutes." >&2
        fi
      fi
      sleep 5 & wait $!
    done
    ;;

  copy)
    reason="${2:?Usage: backup.sh copy <reason>}"
    copy_lamps
    name="$reason-$(date -u +%Y-%m-%d-%H%M%S)-${APP_VERSION:0:12}.dump"
    pg_dump --format=custom --file="$name.partial"
    pg_restore --list "$name.partial" > /dev/null
    mv "$name.partial" "$name"
    # Only complete copies made by this script, and only after a new one succeeded. The lists of lamps stay.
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

  *) echo "Usage: backup.sh watch | copy <reason> | restore <file>" >&2; exit 2 ;;
esac
