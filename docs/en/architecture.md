[Slovenská verzia](../sk/architecture.md)

# Architecture

## System components

In production (`docker-compose.production.yml`), the application runs on a single Linux host behind an external reverse proxy:

```
Browser (HTTPS)
  -> External reverse proxy (TLS, X-Forwarded-For, external network: proxy)
       -> web (Nginx 1.30, port 8080, static IP WEB_IP on internal)
            ├── PUBLIC_HOST  -> static SPA (/usr/share/nginx/public)
            ├── ADMIN_HOST   -> static SPA (/usr/share/nginx/admin)
            └── /api/*       -> backend (Express 4, port 5000, internal + egress)
                                   ├── db (PostGIS 16, internal network ONLY)
                                   ├── SMTP server (e-mail OTP when configured)
                                   └── AUSEMIO endpoint (only when dual-gated live forwarding is on)
       backup (PostGIS 16, internal network ONLY) -> /backups volume
```

### Container boundaries

- `web`: Runs unprivileged (`101:101`) with `cap_drop: [ALL]` and `256m` memory limit. Serves two separate SPAs based on `Host` (`PUBLIC_HOST` / `ADMIN_HOST`). Proxies `/api/*` to `backend:5000` with `client_max_body_size 17m`, gzip enabled, and `X-Forwarded-For`/`X-Forwarded-Proto: https`. Unknown paths return HTTP `404` rendered via `/index.html`.
- `backend`: Runs as `node` with `cap_drop: [ALL]` and `768m` memory limit. Attached to `internal` (to `db` and `web`) and `egress` (outbound SMTP and AUSEMIO only). On startup it checks DB connectivity and exact migration checksums (`assertMigrationsCurrent`), verifies the SHA-256 manifest of `kosice-city.geojson`, and starts in-process workers (lamp import queue and e-mail verification cleanup).
- `db`: PostGIS 16 on `internal` only. Production separates access across four roles: `postgres` (DBA/backup), `lighting_migrator` (schema owner), `lighting_runtime` (HTTP backend), and `lighting_bootstrap` (first-admin setup).
- `backup`: Runs `database/production/backup.sh watch` on `internal` only, writing daily custom-format dumps and per-change `lamps-*.csv` snapshots to `BACKUP_DIR`.
- One-shot `tools` profile containers: `migrations` (`lighting_migrator`) and `first-admin` (`lighting_bootstrap`).

### Frontend isolation

Public (`frontend/apps/public/`) and admin (`frontend/apps/admin/`) compile to separate bundles. A Vite plugin (`frontend/scripts/assertFrontendModuleGraph.ts`) fails the build if public imports admin code or if admin imports public code or `leaflet`. `frontend/scripts/productionBuildConfig.ts` rejects any `VITE_*` env var matching secret-like names (`API_KEY`, `SECRET`, `PASSWORD`, `TOKEN`, `PRIVATE_KEY`). During the Docker build, `frontend/Dockerfile.production` extracts `{z}` tile URL hosts from compiled public assets and writes them into Nginx `Content-Security-Policy` (`img-src`).

## Typical request flow: submitting a fault report

1. In `frontend/apps/public/src/pages/MapPage/MapPage.tsx`, the browser fetches `GET /api/light-points` (`services/lightPointsApi.ts`) and renders clustered lamps.
2. Selecting a lamp opens `ReportFormPage.tsx`, which checks `GET /api/reports/submission/status` and `GET /api/reports/email-verification/status` (`services/api.ts`). Form drafts stay in `localStorage` and attachments in IndexedDB (`utils/reportDraft/`) for up to 30 days.
3. On submit, `utils/buildReportFormData.ts` builds `multipart/form-data` and calls `POST /api/reports`.
4. Nginx checks the optional pre-launch cookie (`frontend/nginx/access.inc.template`) and forwards `/api/reports` to `backend:5000`.
5. `backend/src/app.ts` sets `Cache-Control: no-store` and verifies `Host === PUBLIC_ORIGIN` via `createHostBoundary` (`middleware/productionRequestBoundary.ts`).
6. `backend/src/routes/reports.routes.ts` applies `createReportRateLimit` (`20` requests / `10 min` per IP) and `createReportUpload` (`middleware/reportUpload.ts`: max 5 files, 10 MiB each, 16 MiB total, magic-byte validation in `domain/attachmentType.ts`; file bytes are buffered in memory only when `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS`).
7. `readReportDraft` (`integrations/ausemio/reportDraft.ts`) enforces a strict field allowlist, validates `properties[vyber_sluzby]="2"`, lamp ID, UUID `submissionAttemptId`, E.164 phone (`utils/phone.ts`), e-mail, locale, and fault type.
8. `PostgresFaultHistoryStore.recordSubmission` (`services/faultHistory/recordSubmission.ts`) opens a DB transaction, acquires `pg_advisory_xact_lock(194733, hashtext(attemptId))`, checks `report_deliveries` and `report_submission_attempts` for idempotent repeats, locks the lamp (`FOR UPDATE`), verifies the lamp lies inside `backend/src/data/service-area/kosice-city.geojson` (`domain/serviceArea.ts` using JSTS `IndexedPointInAreaLocator`), consumes any required e-mail OTP token in the same transaction, computes automatic recurrence notes (`previousReports.ts`, `automaticNotes.ts`), and writes metadata-only rows into `fault_report_history` and `report_submission_attempts`.
9. If AUSEMIO forwarding is enabled:
   - Before calling the city endpoint, `noteDeliveryStarted` records a pre-delivery row in `report_deliveries` on a separate DB connection so crashes or timeouts cannot cause duplicate forwarding.
   - `ausemioSubmitter.ts` builds the multipart request (`buildReportMultipart.ts`) and POSTs to `AUSEMIO_SUBMIT_URL`, logging a redacted trace to `integration_logs` (`deliveryLog.ts`).
   - If the city accepts -> `report_deliveries.status = 'sent'`, responds `200`.
   - If the city refuses -> rolls back transaction and restores `report_deliveries`, responds `502`.
   - If the response is uncertain/timed out -> marks `report_deliveries.status = 'unconfirmed'`, responds `202` with `retryAfterSeconds: 600`.
10. The browser clears the local draft on `200`/`202` and navigates to `/result`.

## Database schema

Ten migrations live in `backend/src/db/migrations/` (`0001`–`0010`) and are tracked with SHA-256 checksums in `schema_migrations`. Extensions installed: `pgcrypto`, `postgis`, `pg_trgm`.

| Table | Purpose | Key relationships and constraints |
|---|---|---|
| `light_points` | Minimal street-lamp inventory (`id`, `inventory_number`, `geom`, timestamps) | Unique `inventory_number` (`COLLATE "C"`), trigram GIN index, PostGIS GIST index; `CHECK` enforces `canonical_inventory_number()` |
| `fault_report_history` | Metadata-only fault history (`submitted_at`, `service_code=2`, `fault_type_code`, `target_kind`, `light_point_id`, `target_geom`, `automatic_notes`) | Intentionally no FK to `light_points` so deleting lamps preserves history; never stores contacts, descriptions, or photos |
| `report_submission_attempts` | 30-day idempotency ledger (`attempt_id` UUID PK, `history_id`, `expires_at`) | `history_id` UNIQUE FK -> `fault_report_history.id` (`ON DELETE CASCADE`) |
| `report_deliveries` | Pre-delivery guard and receipt code (`attempt_id` PK, `code` e.g. `7F3A-21`, `status` `unconfirmed\|sent`, `history_id`) | `history_id` UNIQUE FK -> `fault_report_history.id` (`ON DELETE CASCADE`) |
| `integration_logs` | Redacted AUSEMIO request/response audit records | Append-only (`SELECT, INSERT`) for `lighting_runtime` |
| `email_verification_challenges` | Short-lived e-mail OTP state (`intent_id` PK, 32-byte HMAC digests for e-mail, OTP, and token) | `attempt_count` (`0..5`), `send_count` (`1..3`); never stores raw e-mails or codes |
| `email_verification_rate_limits` | Hourly fixed-window OTP rate counters | PK `(scope, key_digest)` where `scope IN ('send_email','send_ip','verify_email','verify_ip')` |
| `app_settings` | Runtime feature switches (`email_verification_enabled`, `ausemio_forwarding_enabled`) | PK `key` (`TEXT`), `value` (`JSONB`) |
| `admins` | Admin accounts (`username`, bcrypt `password_hash`, `full_name`, `is_active`) | Lowest `id` (`min(id)`) is the main administrator |
| `admin_refresh_sessions` | Rotating refresh sessions (`id` UUID = JWT `jti`, SHA-256 `token_hash`) | `admin_id` FK -> `admins.id` (`ON DELETE CASCADE`) |
| `admin_activity_logs` | Admin actions (`action`, `entity_type`, `entity_id`, `details`, username snapshot) | `admin_id` FK -> `admins.id` (`ON DELETE SET NULL`) |
| `import_batches` | Async bulk lamp import state, counters, lease, and confirmation key | `uploaded_by_admin_id` -> `admins.id`; partial unique index enforces at most one `processing` batch |
| `import_batch_rows` | Staged rows and per-row outcomes for each import batch | `batch_id` FK -> `import_batches.id` (`ON DELETE CASCADE`); unique `(batch_id, source_row_number)`; `payload` nulled after processing |
| `inventory_audit_events` | Audit history of lamp creates, updates, and deletes | `actor_admin_id` -> `admins.id`, `import_batch_id` -> `import_batches.id` (`ON DELETE SET NULL`) |

## Non-obvious design decisions

- **Metadata-only persistence:** Resident contact data, descriptions, and photos are never written to PostgreSQL or disk. When `AUSEMIO_LIVE_CONFIRM` is unset, `reportUpload.ts` validates attachment magic bytes and discards chunks on the fly without buffering them.
- **Dual-gated AUSEMIO forwarding:** Live city forwarding requires three independent gates: `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS` on the server, an admin toggling forwarding on with confirmation string `ODOSLAT`, and the resident checking `forwardingConsent=true`. `getAusemioForwardingEnabled()` is never cached so disabling takes effect immediately (unlike `getEmailVerificationEnabled()`, which caches for 30 s).
- **Minimal lamp schema:** Migration `0008` removed address/district/type/status columns from `light_points` so reports only reference verified lamp IDs and coordinates inside the Košice GeoJSON boundary. No geocoding service (Nominatim or Geoapify) is used.
- **Pre-compressed lamp list cache (`lampList.ts`):** `GET /api/light-points` caches both plain JSON and gzipped Buffer in memory for `30 s` and invalidates on any lamp write or import.
- **Password-bound stateless access JWTs:** Admin access tokens (`1 h`) embed `pwd = sha256(passwordHash).slice(0, 16)`. Changing a password immediately invalidates active access tokens without a denylist; refresh tokens (`30 d`) rotate on every refresh.
- **Optimistic concurrency:** `PUT /api/admin/street-lights/:id` checks `updated_at` and returns `409 LAMP_CHANGED` if edited concurrently.
- **Least-privilege DB grants:** `database/production/grant-application-roles.sql` runs on every release, revokes all grants first, forbids role memberships, restricts `fault_report_history`, `inventory_audit_events`, `admin_activity_logs`, and `integration_logs` to append-only for `lighting_runtime`, and grants column-level privileges on `admins`.
