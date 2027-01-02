[Slovenská verzia](../sk/api.md)

# API reference

## Authentication and security boundaries

- **Base URL:** All endpoints are mounted under `/api` with `Cache-Control: no-store`.
- **Host boundary (production only):** When `NODE_ENV=production`, a mismatched `Host` header returns `403`:
  ```json
  { "success": false, "code": "request_origin_rejected", "message": "Request origin is not allowed." }
  ```
  `/api/health` accepts `PUBLIC_HOST` or `ADMIN_HOST`. `/api/light-points*` and `/api/reports*` accept `PUBLIC_HOST` only. `/api/admin/*` accepts `ADMIN_HOST` only.
- **Admin authentication:** Cookie-based. `POST /api/admin/auth/login` sets `access_token` (1 h) and `refresh_token` (30 d) cookies (`__Host-access_token` and `__Host-refresh_token` in production, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production). Protected routes return `401` when the access cookie is missing, expired, or invalidated by a password change.
- **Admin CSRF guard (production only):** All `POST`, `PUT`, `PATCH`, and `DELETE` requests under `/api/admin/*` reject if `Sec-Fetch-Site` is present and not `same-origin`, and require `Origin === ADMIN_ORIGIN` (or an HTTPS `Referer` with matching origin). Failure returns `403 request_origin_rejected`.

## Common rules

### Two error formats

1. **Standard endpoints** (all routes except `/api/reports*`, handled by `backend/src/middleware/errorHandler.ts`):
   ```json
   { "success": false, "message": "Human-readable error", "code": "OPTIONAL_CODE", "details": {} }
   ```
   Unmatched route: `404 { "success": false, "message": "Route not found" }`. Multer `LIMIT_FILE_SIZE` or oversized body: `413`. Malformed JSON or PostgreSQL null-byte/encoding error (`22021`, `22P05`): `400`. Unhandled `>= 500` errors return `"Internal server error"`.
2. **Reports and e-mail verification endpoints (`/api/reports/*`):**
   ```json
   { "success": false, "error": { "code": "ERROR_CODE", "message": "Optional message" } }
   ```
   `message` is included on `/api/reports` submission and rate-limit responses and omitted on `/api/reports/email-verification/*`.

### Pagination

Paginated admin endpoints accept `page` (`1`..`1000000`, default `1`) or `offset` (`0`..), and `limit` (`1`..`100`, default `20` for street lights, `25` for history/logs).

---

## Health

### `GET /api/health`
- **Access:** Public or admin host, no auth.
- **Purpose:** Executes `SELECT 1` to verify database connectivity.
- **Response (`200`):** `{ "status": "ok" }`
- **Errors:** `500` if DB check fails.

---

## Public light points

Requires `PUBLIC_HOST` in production, no auth.

### `GET /api/light-points`
- **Purpose:** Lists all registered street lamps (cached 30 s in memory; returns pre-compressed `gzip` when `Accept-Encoding: gzip` is sent, with `Vary: Accept-Encoding`).
- **Response (`200`):**
  ```json
  { "success": true, "data": [{ "id": 1, "inventory_number": "DEMO-001", "latitude": "48.716385", "longitude": "21.261074" }] }
  ```

### `GET /api/light-points/:id`
- **Purpose:** Returns a single street lamp.
- **Response (`200`):** `{ "success": true, "data": { "id": 1, "inventory_number": "DEMO-001", "latitude": "48.716385", "longitude": "21.261074" } }`
- **Errors:** `404` unknown or non-integer ID.

---

## Public e-mail OTP verification

Requires `PUBLIC_HOST` in production, no auth.

### `GET /api/reports/email-verification/status`
- **Purpose:** Checks whether e-mail OTP verification is currently required.
- **Response (`200`):** `{ "enabled": false }`
- **Errors:** `503 EMAIL_VERIFICATION_UNAVAILABLE`.

### `POST /api/reports/email-verification/request`
- **Purpose:** Sends a 6-digit OTP code (valid 10 min) via SMTP. Strict JSON keys only.
- **Rate limits (1 h window):** `3` sends/e-mail, `15` sends/IP; `60 s` resend cooldown; max `3` sends per `intentId`.
- **Request:** `{ "email": "resident@example.sk", "locale": "sk", "intentId": "<optional-uuidv4>" }`
- **Response (`200`):** `{ "success": true, "intentId": "<uuidv4>", "expiresInSeconds": 600, "retryAfterSeconds": 60 }`
- **Errors:** `400 EMAIL_VERIFICATION_INVALID_REQUEST` / `EMAIL_VERIFICATION_INVALID_EMAIL`, `404 EMAIL_VERIFICATION_DISABLED` / `EMAIL_VERIFICATION_NOT_FOUND`, `410 EMAIL_VERIFICATION_EXPIRED`, `429 EMAIL_VERIFICATION_RATE_LIMITED` (`Retry-After`) / `EMAIL_VERIFICATION_RESEND_COOLDOWN` (`Retry-After`) / `EMAIL_VERIFICATION_SEND_LIMIT`, `503 EMAIL_VERIFICATION_DELIVERY_UNAVAILABLE` / `EMAIL_VERIFICATION_UNAVAILABLE`.

### `POST /api/reports/email-verification/verify`
- **Purpose:** Verifies a 6-digit OTP and returns a single-use verification token. Strict JSON keys only.
- **Rate limits (1 h window):** `15` attempts/e-mail, `30` attempts/IP; max `5` attempts per challenge.
- **Request:** `{ "intentId": "<uuidv4>", "email": "resident@example.sk", "code": "123456" }`
- **Response (`200`):** `{ "success": true, "verificationToken": "<43-char-base64url>", "expiresInSeconds": 540 }`
- **Errors:** `400 EMAIL_VERIFICATION_INVALID_REQUEST` / `EMAIL_VERIFICATION_INVALID_EMAIL` / `EMAIL_VERIFICATION_INVALID_CODE`, `404 EMAIL_VERIFICATION_DISABLED` / `EMAIL_VERIFICATION_NOT_FOUND`, `409 EMAIL_VERIFICATION_ALREADY_USED`, `410 EMAIL_VERIFICATION_EXPIRED`, `429 EMAIL_VERIFICATION_RATE_LIMITED` (`Retry-After`) / `EMAIL_VERIFICATION_ATTEMPTS_EXHAUSTED`, `503 EMAIL_VERIFICATION_UNAVAILABLE`.

---

## Public fault reports

Requires `PUBLIC_HOST` in production, no auth.

### `GET /api/reports/phone-verification/status`, `POST /api/reports/phone-verification/request`, `POST /api/reports/phone-verification/verify`
- **Purpose:** Same 6-digit OTP lifecycle as e-mail verification, delivered over SMS (`phone` normalized to international E.164 format). Uses HMAC domain-separated digests in the same verification tables.
- **Request (`request`):** `{ "phone": "+421901234567", "locale": "sk", "intentId": "<optional-uuidv4>" }`
- **Request (`verify`):** `{ "intentId": "<uuidv4>", "phone": "+421901234567", "code": "123456" }`
- **Errors:** `PHONE_VERIFICATION_*` equivalents of the e-mail verification error codes.

### `GET /api/reports/submission/status`
- **Purpose:** Reports whether live AUSEMIO forwarding is currently active.
- **Response (`200`):** `{ "forwarding": false }`

### `POST /api/reports`
- **Purpose:** Validates and records a metadata-only fault report and optionally forwards it to AUSEMIO. Rate limit: `20` requests / `10 min` per IP (`429 REPORT_RATE_LIMITED`).
- **Request:** `multipart/form-data` (strict field allowlist; unknown or repeated text fields fail `400 REPORT_INVALID`; max 5 files in `files[]`, 10 MiB/file, 16 MiB total; magic-byte allowed types: JPEG, PNG, GIF, WebP, HEIC/HEIF, AVIF, PDF).

| Field | Required | Notes |
|---|---|---|
| `properties[vyber_sluzby]` | Yes | Must equal `"2"` |
| `lightPointId` | Yes | Positive integer lamp ID inside Košice boundary |
| `submissionAttemptId` | Yes | UUID for 30-day idempotency |
| `properties[tel_cislo]` | Yes | Normalized to E.164 (`0...` 10-digit treated as `+421`) |
| `email` | Yes | Valid e-mail (<= 254 chars) |
| `locale` | Yes | `sk` or `en` |
| `properties[typ_poruchy]` | Required in UI (optional in API) | One of `Q`, `Q1`, `Q2`, `Q3`, `Q4`, `Q6`, `Q10`, `Q61`, `Q99` |
| `properties[iny_druh_poruchy]` | Only if `typ_poruchy=Q99` | <= 2,000 chars; forbidden for other fault types |
| `properties[detail_decription]` | No | <= 2,000 chars (AUSEMIO field spelling `decription`) |
| `forwardingConsent` | If forwarding is on | Must be `"true"` |
| `emailVerificationIntentId`, `emailVerificationToken` | If e-mail OTP is on | Returned by `/api/reports/email-verification/*` |
| `phoneVerificationIntentId`, `phoneVerificationToken` | If SMS OTP is on | Returned by `/api/reports/phone-verification/*` |
| `files[]` | No | 0–5 attachments |

- **Response (`200` confirmed/local, or `202` unconfirmed AUSEMIO delivery):**
  ```json
  { "success": true, "duplicate": false, "forwarded": false, "filesReceived": 1, "receiptId": "7F3A-21" }
  ```
  On `202`, also includes `"unconfirmed": true, "retryAfterSeconds": 600`.
- **Errors:** `400 REPORT_INVALID`, `400 REPORT_FILE_TYPE`, `400/404/422 REPORT_INVALID_LAMP`, `403 EMAIL_VERIFICATION_REQUIRED`, `409 REPORT_FORWARDING_CONSENT_REQUIRED`, `413 REPORT_TOO_LARGE`, `429 REPORT_RATE_LIMITED`, `502 REPORT_FORWARDING_FAILED` (city refused or `>= 4` parallel deliveries), `503 REPORT_UNAVAILABLE`.

---

## Admin authentication

Requires `ADMIN_HOST` in production. Write endpoints require CSRF headers.

| Method & path | Purpose | Request | Response | Errors |
|---|---|---|---|---|
| `POST /api/admin/auth/login` | Sign in and set cookies. Rate limit (failed only, 15 min): `20` per IP+username, `100` per IP | `{ username, password }` | `200 { success: true, data: { id, username, fullName, isMain } }` | `400`, `401`, `429` |
| `POST /api/admin/auth/refresh` | Rotate refresh session and issue fresh cookies | Refresh cookie | `200 { success: true, data: <AdminUser> }` | `401` |
| `POST /api/admin/auth/logout` | Revoke refresh session and clear both cookies | Refresh cookie (optional) | `200 { success: true, message: "Logged out" }` | — |
| `GET /api/admin/auth/me` | Return current admin or `null` | Session cookies | `200 { success: true, data: <AdminUser \| null> }` | `401` if access expired while refresh cookie exists |

---

## Admin accounts

Requires `ADMIN_HOST` and admin session.

| Method & path | Access | Request body | Response | Errors |
|---|---|---|---|---|
| `POST /api/admin/accounts` | Any admin | `{ username (3–80 [A-Za-z0-9._-]), password (12+ chars, <=72 bytes), fullName? (1–200) }` | `201 { success: true, data: { id, username } }` | `400`, `409` |
| `GET /api/admin/accounts` | Main admin (`isMain`) | — | `200 { success: true, data: [{ id, username, fullName, createdAt, isMain }] }` | `403` |
| `PUT /api/admin/accounts/:id/password` | Main admin | `{ password }` (invalidates all sessions and access tokens) | `200 { success: true, data: null }` | `400`, `403`, `404` |
| `DELETE /api/admin/accounts/:id` | Main admin | — (cannot delete main admin) | `200 { success: true, data: null }` | `403`, `404`, `409` |

---

## Admin street lights and import/export

Requires `ADMIN_HOST` and admin session.

| Method & path | Purpose | Parameters / Body | Response | Errors |
|---|---|---|---|---|
| `GET /api/admin/street-lights` | Paginated lamp list with report counts | Query: `page`, `limit` (<=100, default 20), `search` (<=100 chars), `sortBy` (`id\|inventory_number\|created_at\|updated_at\|report_count\|last_report`), `sortOrder` (`asc\|desc`), `period` (`all\|24h\|7d\|30d\|90d`), `reportedOnly=true` | `200 { success: true, data: { items, pagination } }` | `400` |
| `GET /api/admin/street-lights/export` | Streamed export (`street-lights-YYYY-MM-DD.<fmt>`) | Query: `format` (`csv` default, `json`, `geojson`), `search` | `200` file stream | `400` |
| `GET /api/admin/street-lights/:id` | Single lamp detail | Param: `id` | `200 { success: true, data: <Lamp> }` | `400`, `404` |
| `POST /api/admin/street-lights` | Create lamp | `{ inventory_number (or inventoryNumber), latitude, longitude, allow_outside? }` | `201 { success: true, data: <Lamp> }` | `400`, `409`, `422 LAMP_OUTSIDE_CITY` |
| `PUT /api/admin/street-lights/:id` | Update lamp (optimistic lock via `updated_at`) | Partial `{ inventory_number, latitude, longitude, updated_at?, allow_outside? }` | `200 { success: true, data: <Lamp> }` | `400`, `404`, `409` (`LAMP_CHANGED` or duplicate), `422 LAMP_OUTSIDE_CITY` |
| `DELETE /api/admin/street-lights/:id` | Delete lamp | Param: `id` | `200 { success: true, message: "Svetelný bod bol odstránený" }` | `400`, `404` |
| `POST /api/admin/street-lights/import/preview` | Upload file and create 15-min preview batch | Multipart `file` (<=16 MiB CSV/TSV/TXT/JSON/GeoJSON); Query: `columns=n,lat,lon`, `page`, `limit` | `200 { success: true, data: <ImportPreview> }` | `400`, `413`, `422 IMPORT_COLUMNS_UNKNOWN` |
| `GET /api/admin/street-lights/import/preview/:previewId` | Page/sort preview rows (uploading admin only) | Query: `page`, `limit`, `sortBy` (`rowIndex\|inventoryNumber\|action\|message`), `sortOrder` | `200 { success: true, data: <ImportPreview> }` | `400`, `404` |
| `POST /api/admin/street-lights/import/confirm` | Enqueue previewed batch (idempotent) | `{ previewId, allowUpdate }` | `202 { success: true, data: { batchId, status, totalRows } }` | `400` |
| `GET /api/admin/street-lights/imports/:id` | Import batch status and counters | Param: `id` | `200 { success: true, data: <ImportBatch> }` | `400`, `404` |
| `GET /api/admin/street-lights/imports/:id/rows` | Inspect rows of an import batch | Query: `outcome`, `limit` (default 50, <=100), `cursor`, `page` | `200 { success: true, data: { items, nextCursor } }` | `400`, `404` |

---

## Admin fault history, logs, and settings

Requires `ADMIN_HOST` and admin session.

| Method & path | Purpose | Parameters / Body | Response | Errors |
|---|---|---|---|---|
| `GET /api/admin/reports/overview` | Inventory count, 24h/7d/30d report counts, latest 8 reports with delivery status/code | — | `200 { success: true, data: { inventoryTotal, reports24h, reports7d, reports30d, recent } }` | — |
| `GET /api/admin/reports/history` | Paginated metadata-only fault history | Query: `limit` (1–100, default 25), `page` or `offset` | `200 { success: true, data: { items, total, pagination } }` | `400` |
| `GET /api/admin/logs/activity` | Admin activity log | Query: `limit` (1–100, default 25), `page` or `offset` | `200 { success: true, data: { items, total, limit, offset } }` | `400` |
| `GET /api/admin/logs/inventory` | Manual lamp CRUD audit log (`import_batch_id IS NULL`) | Same | `200 { success: true, data: { items, total, limit, offset } }` | `400` |
| `GET /api/admin/logs/imports` | Bulk import batch log | Same | `200 { success: true, data: { items, total, limit, offset, page, totalPages } }` | `400` |
| `GET /api/admin/logs/integration` | Latest 100 redacted AUSEMIO delivery logs (no pagination params) | — | `200 { success: true, data: [{ id, reference_code, integration_type, status, error_message, created_at }] }` | — |
| `GET /api/admin/settings/contact-verification` | Combined e-mail and SMS OTP switches with live SMTP and SMS health checks | — | `200 { success: true, data: { email, phone } }` | — |
| `GET /api/admin/settings/email-verification` | Current e-mail OTP switch and SMTP readiness | — | `200 { success: true, data: { enabled, mailConfigured } }` | — |
| `PUT /api/admin/settings/email-verification` | Toggle e-mail OTP verification | Exact body `{ enabled: boolean }` | `200 { success: true, data: { enabled, mailConfigured } }` | `400`, `409` if `!mailConfigured` |
| `GET /api/admin/settings/phone-verification` | Current SMS OTP switch and SMS gateway readiness | — | `200 { success: true, data: { enabled, smsConfigured } }` | — |
| `PUT /api/admin/settings/phone-verification` | Toggle SMS OTP verification | Exact body `{ enabled: boolean }` | `200 { success: true, data: { enabled, smsConfigured } }` | `400`, `409` if `!smsConfigured` |
| `GET /api/admin/settings/ausemio-forwarding` | Current AUSEMIO switch, server permission, and target URL | — | `200 { success: true, data: { enabled, allowed, target } }` | — |
| `PUT /api/admin/settings/ausemio-forwarding` | Toggle real AUSEMIO forwarding | `{ enabled: boolean, confirmation?: "ODOSLAT" }` (`confirmation` required when enabling) | `200 { success: true, data: { enabled, allowed, target } }` | `400`, `409` if `!allowed` |
