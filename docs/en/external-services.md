[Slovenská verzia](../sk/external-services.md)

# External services

Server-side external calls happen only from the `backend` container over the `egress` Docker network (SMTP and optional AUSEMIO). Map tiles are fetched directly by the visitor's browser.

| Service | Caller | Provider dependency | Configuration | Required? |
|---|---|---|---|---|
| Map tiles | Visitor's browser | Provider-independent (any `{z}/{x}/{y}` tile URL; defaults to OpenStreetMap) | `MAP_TILE_URL`, `MAP_TILE_URL_DARK`, `MAP_ATTRIBUTION`, `MAP_MAX_ZOOM` (build-time) | Optional (defaults to OpenStreetMap) |
| Outgoing e-mail (SMTP) | `backend` container | Provider-independent (any standard SMTP server) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Optional (required only when e-mail OTP is enabled) |
| Outgoing SMS (HTTP gateway) | `backend` container | `seven.io` REST API (swappable in `smsVerificationProvider.ts`) | `SMS_API_KEY`, `SMS_FROM`, `SMS_API_URL` | Optional (required only when SMS OTP is enabled) |
| Service outage alerts | `backend` container | Sent via the configured SMTP server (`serviceHealthMonitor.ts`) | `ALERT_EMAIL` | Optional (notifies when SMS gateway or map tiles fail, at most once per 6 h per outage) |
| AUSEMIO reporting endpoint | `backend` container | Municipal AUSEMIO multipart contract (`backend/src/integrations/ausemio/`) | `AUSEMIO_SUBMIT_URL`, `AUSEMIO_LIVE_CONFIRM` | Optional (disabled by default) |

## Map tiles

- Fetched directly by the resident's browser; `backend` never fetches tiles.
- Defaults to OpenStreetMap (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, max zoom `19`).
- The city can choose any commercial or self-hosted `{z}/{x}/{y}` tile provider (for example CARTO) via `MAP_TILE_URL*` before building the frontend image. `frontend/Dockerfile.production` extracts tile origins automatically and writes them into Nginx `Content-Security-Policy` (`img-src`).
- No third-party geocoding service (Nominatim or Geoapify) is used.

## Outgoing e-mail (SMTP)

- Uses standard SMTP via `nodemailer` (`backend/src/services/emailVerification/emailVerificationProvider.ts`), so the city can use its own mail server or any SMTP provider without code changes.
- Port `465` uses implicit TLS; any other port enforces STARTTLS (`requireTLS: true`) when `SMTP_USER` is set.
- If SMTP delivery fails, the newly created challenge is deleted immediately and the resident receives `503 EMAIL_VERIFICATION_DELIVERY_UNAVAILABLE`.

## AUSEMIO municipal reporting endpoint

- Target URL: `AUSEMIO_SUBMIT_URL` (default `https://kosice.ausem.io/public_issues`).
- Disabled by default. Real HTTP requests happen **only** when all three gates are active: `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS` on the server, forwarding enabled in Admin Settings (requiring confirmation string `ODOSLAT`), and `forwardingConsent=true` from the resident.
- Parallel outbound deliveries are capped at `4` (`MAX_PARALLEL_DELIVERIES`). Before sending, `report_deliveries` records the attempt on an independent DB connection so timeouts (`202` `unconfirmed`) never trigger duplicate submissions. Redacted request/response traces are stored in `integration_logs`.
