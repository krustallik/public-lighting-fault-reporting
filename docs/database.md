# Database

PostgreSQL 16 with `postgis` (positions), `pgcrypto` (random ids) and `pg_trgm` (search inside a text).

```mermaid
erDiagram
  admins ||--o{ admin_refresh_sessions : has
  admins ||--o{ admin_activity_logs : does
  admins ||--o{ import_batches : uploads
  admins ||--o{ inventory_audit_events : changes
  import_batches ||--o{ import_batch_rows : contains
  import_batches ||--o{ inventory_audit_events : causes
  fault_report_history ||--o| report_submission_attempts : receipt
  fault_report_history |o--o| report_deliveries : "sent to the city"
  light_points |o..o{ fault_report_history : "id only, no key"
```

| Table | One row is | Notes |
|---|---|---|
| `light_points` | a lamp | unique `inventory_number`, position `geom` in WGS 84 |
| `fault_report_history` | a report | time, kind of fault, lamp, its position, notes |
| `report_submission_attempts` | receipt of a report | recognises a repeat for 30 days |
| `report_deliveries` | a report sent to the city | code, `sent` or `unconfirmed` |
| `admins` | an administrator | password as a bcrypt hash; the one with the lowest id is the first administrator |
| `admin_refresh_sessions` | a login | digest of the token |
| `admin_activity_logs` | a login, a change of an account or of sending | |
| `inventory_audit_events` | a change of a lamp | who, old and new values |
| `import_batches`, `import_batch_rows` | an uploaded file and its rows | the content of a row is deleted once it is written |
| `integration_logs` | an attempt to send to AUSEMIO | without personal data |
| `email_verification_challenges`, `email_verification_rate_limits` | a sent code, a counter | only digests |
| `app_settings` | a setting switched in the administration | |
| `schema_migrations` | an applied migration | with its checksum |

- A report keeps the id and position of its lamp, but has no foreign key: deleting a lamp must not change old reports.
- Names of administrators and pole numbers are copied into the logs, so the logs stay readable after a deletion.
- Rules are in the database too: valid positions, allowed states, one import written at a time.

## Migrations

`backend/src/db/migrations`, applied in order, each in a transaction. The server starts only when all of them are applied. An
edited old migration is refused by its checksum. There are no steps back: a release copies the database first, and
[a copy can be restored](maintenance.md#restore-the-database).

## Roles

| Role | Used by | May |
|---|---|---|
| `postgres` | first start, granting of rights, copies | everything |
| `lighting_migrator` | migrations | own and change the tables |
| `lighting_runtime` | the server | read and write data; reports and logs can only be added |
| `lighting_bootstrap` | the command `first-admin` | add the first administrator, replace a password |

`database/production/init-roles.sh` creates them on the first start. `grant-application-roles.sql` sets the rights again with every
release from a list, so a new table is closed until it is added there.

On a computer of a developer everything runs as `postgres`.
