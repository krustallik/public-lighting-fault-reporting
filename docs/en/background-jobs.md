[Slovenská verzia](../sk/background-jobs.md)

# Background jobs and data import

## Background workers

### 1. Street-lamp import queue (`backend`)

Runs inside `backend` (`backend/src/services/streetLightsImport/importQueueWorker.ts`) under a PostgreSQL advisory lock so only one instance processes imports at a time.

- Polls continuously, expires unconfirmed `preview` batches (> 15 min old), and recovers stale `processing` leases.
- Processes one batch at a time in 100-row atomic SQL chunks, falling back row-by-row on constraint errors so valid rows still succeed.
- **Supported import formats:** CSV, TSV, TXT (auto-detected delimiters `;`, `,`, `\t`, `|`, plus `sep=` header), JSON (array, `{ items }`, `{ data }`, or object), and GeoJSON (`FeatureCollection` of `Point`). Decodes UTF-16LE/BE, strict UTF-8, or Windows-1250. Rejects `.xls`/`.xlsx`.
- **Limits and rules:** Max `16 MiB`, `50,000` rows, `500` columns, `10,000` chars/cell. Unwraps Excel `="00123"`, rejects formula prefixes (`= + - @`) and scientific notation, and never deletes existing lamps. If columns cannot be auto-detected, `POST /api/admin/street-lights/import/preview` returns `422 IMPORT_COLUMNS_UNKNOWN` with a 3-row sample for manual `?columns=n,lat,lon` mapping.

### 2. E-mail OTP cleanup (`backend`)

`backend/src/services/emailVerification/cleanup.ts` periodically removes expired OTP challenges (1 hour after expiry) and rate-limit counters older than 2 days from `email_verification_challenges` and `email_verification_rate_limits`.

### 3. Database and lamp backup watcher (`backup`)

Runs `database/production/backup.sh watch`:

- Every `5 s`: Watches `light_points` for changes and exports `lamps-<utc>.csv` snapshots (never auto-deleted).
- Every `10 min`: Creates a daily `pg_dump --format=custom` backup if none exists within the last `1430 min`, verifies it with `pg_restore --list`, swaps atomically, and deletes `.dump` files older than `BACKUP_DAYS` (default `30`). Container healthcheck verifies a `daily-*.dump` exists within the last `26 h`.
