[Slovenská verzia](README.sk.md)

# Public Lighting Fault Reporting (Košice)

Web application for residents of Košice to select a registered street lamp on a map and submit a public-lighting fault report in Slovak or English. Reports are stored only as metadata (no resident contacts, descriptions, or photos are persisted), with optional forwarding to the municipal AUSEMIO system and optional e-mail OTP verification. Administrators manage the lamp inventory (CRUD and bulk import/export), inspect metadata-only fault history and audit logs, and toggle runtime switches in a separate admin portal.

## Requirements

- Docker and Docker Compose (for running the full stack locally and running database tests)
- Node.js `24.24.0` (exact version used in Dockerfiles and CI) and npm (for running checks, tests, or apps outside Docker)
- PostgreSQL `16` with PostGIS `3.6` (or `3.7`), `pgcrypto`, and `pg_trgm` if running the backend directly without Docker
- Python 3 (only if regenerating the Košice service-area boundary via `npm --prefix backend run generate:service-area`)

## Run locally

### With Docker Compose

1. Clone the repository and enter the directory:
   ```sh
   git clone https://github.com/krustallik/public-lighting-fault-reporting.git
   cd public-lighting-fault-reporting
   ```
2. Start PostgreSQL, run migrations, and launch the backend plus both frontends:
   ```sh
   docker compose up -d --build
   ```
3. Optional: populate an empty database with 48 demo lamps (`DEMO-001`..`DEMO-048`) and an `admin` account (prints the generated password once):
   ```sh
   docker compose run --rm seed
   ```
4. Open the apps in a browser:
   - Public map: `http://localhost:5173`
   - Admin portal: `http://localhost:5174`
   - Backend API: `http://localhost:5000/api/health`
   - PostgreSQL: `127.0.0.1:5432` (database `lighting_faults_dev`, user `postgres`, password `postgres`)

To stop and remove containers:

```sh
docker compose down
```

### Without Docker (database in Docker only)

1. Start only PostgreSQL:
   ```sh
   docker compose up -d db
   ```
2. Install dependencies in the root, backend, and frontend:
   ```sh
   npm ci
   npm ci --prefix backend
   npm ci --prefix frontend
   ```
3. Run database migrations:
   ```sh
   DB_HOST=127.0.0.1 DB_PORT=5432 DB_NAME=lighting_faults_dev DB_USER=postgres DB_PASSWORD=postgres npm --prefix backend run db:migrate
   ```
4. Start the backend and both frontends in separate terminals:
   ```sh
   DB_HOST=127.0.0.1 DB_PORT=5432 DB_NAME=lighting_faults_dev DB_USER=postgres DB_PASSWORD=postgres npm --prefix backend run dev
   npm --prefix frontend run dev
   npm --prefix frontend run dev:admin
   ```
5. Open `http://localhost:5173` (public) and `http://localhost:5174` (admin). Both Vite dev servers proxy `/api` to `http://127.0.0.1:5000` by default.

## Environment variables

Copy `.env.example` for local port/map overrides, or `.env.production.example` for production. For secret variables marked `(or _FILE)`, you can set `<NAME>_FILE` pointing to a file instead of passing the value directly, but not both.

### Local development (`docker-compose.yml` and `.env.example`)

| Variable | Purpose | Required | Example |
|---|---|---|---|
| `FRONTEND_PORT` | Localhost port for the public Vite server | No | `5173` |
| `ADMIN_FRONTEND_PORT` | Localhost port for the admin Vite server | No | `5174` |
| `BACKEND_PORT` | Localhost port for the Express API | No | `5000` |
| `DB_PORT` | Localhost port for PostgreSQL | No | `5432` |
| `VITE_DEV_PROXY_TARGET` | Backend target for Vite `/api` proxy | No | `http://127.0.0.1:5000` |
| `CHOKIDAR_USEPOLLING` | Enables 1 s file polling inside Docker on Windows/macOS | No | `true` |
| `MAP_TILE_URL` | Light basemap tile URL template (`{z}/{x}/{y}`); defaults to OpenStreetMap | No | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` |
| `MAP_TILE_URL_DARK` | Optional dark basemap tile URL template | No | `https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png` |
| `MAP_ATTRIBUTION` | HTML attribution string shown on maps | No | `&copy; OpenStreetMap contributors` |
| `MAP_MAX_ZOOM` | Maximum map zoom level (defaults to `19`) | No | `18` |

### Backend runtime and production (`docker-compose.production.yml` and `.env.production.example`)

| Variable | Purpose | Required | Example |
|---|---|---|---|
| `NODE_ENV` | Runtime mode; `production` enables strict checks, host boundary, CSRF guard, and `__Host-` cookies | In production | `production` |
| `PORT` | Express HTTP port (defaults to `5000`) | No | `5000` |
| `COMPOSE_PROJECT_NAME` | Compose stack and image prefix (defaults to `lighting`) | No | `lighting` |
| `PUBLIC_HOST` | Public site hostname (builds `PUBLIC_ORIGIN=https://<PUBLIC_HOST>`) | In production | `mapa.example.sk` |
| `ADMIN_HOST` | Admin site hostname (must differ from `PUBLIC_HOST`) | In production | `mapa-admin.example.sk` |
| `PROXY_NETWORK` | External Docker network shared with the host reverse proxy | In production | `proxy` |
| `INTERNAL_SUBNET` | CIDR of the internal Docker network | No | `172.30.0.0/24` |
| `WEB_IP` | Fixed IPv4 of the `web` container on `internal`; matched by `TRUST_PROXY_CIDRS` | No | `172.30.0.250` |
| `TRUST_PROXY_CIDRS` | Trusted reverse-proxy CIDRs (production requires one IPv4 `/32`) | In production | `172.30.0.250/32` |
| `DB_HOST` | PostgreSQL hostname (defaults to `localhost`) | In production | `db` |
| `DB_NAME` | PostgreSQL database name (defaults to `lighting_faults`) | In production | `lighting` |
| `DB_USER` | Runtime database role (must be `lighting_runtime` in production) | In production | `lighting_runtime` |
| `DB_PASSWORD` (or `_FILE`) | Runtime role password (`DB_RUNTIME_PASSWORD` in Compose) | In production | `<32-byte-base64url>` |
| `DB_ADMIN_PASSWORD` | `postgres` superuser password for `db` and `backup` containers | In production | `<32-byte-base64url>` |
| `DB_MIGRATOR_PASSWORD` | `lighting_migrator` password for the `migrations` container | In production | `<32-byte-base64url>` |
| `DB_BOOTSTRAP_PASSWORD` | `lighting_bootstrap` password for the `first-admin` container | In production | `<32-byte-base64url>` |
| `JWT_SECRET` (or `_FILE`) | Unpadded base64url secret (>= 32 bytes) for admin JWTs and email OTP HMAC digests | In production or if OTP enabled | `<32-byte-base64url>` |
| `ACCESS_KEY` | Optional pre-launch gate secret; visitors must open `/vstup/<ACCESS_KEY>` | No | `<random-key>` |
| `EMAIL_VERIFICATION_ENABLED` | Initial default (`true`/`false`) for e-mail OTP before toggled in admin settings | No | `false` |
| `SMTP_HOST` | SMTP host for e-mail OTP codes; when unset, OTP cannot be enabled in admin | If OTP enabled | `smtp.example.sk` |
| `SMTP_PORT` | SMTP port (defaults to `587`; `465` uses implicit TLS, others require STARTTLS when authenticated) | No | `465` |
| `SMTP_USER` | SMTP username (leave empty for unauthenticated relay) | No | `otp@example.sk` |
| `SMTP_PASSWORD` (or `_FILE`) | SMTP password | If `SMTP_USER` set | `<smtp-password>` |
| `MAIL_FROM` | Sender e-mail address (<= 254 chars) | If `SMTP_HOST` set | `otp@example.sk` |
| `PHONE_VERIFICATION_ENABLED` | Initial default (`true`/`false`) for SMS OTP before toggled in admin settings | No | `false` |
| `SMS_API_KEY` (or `_FILE`) | API key for the SMS gateway (`seven.io`) used for phone OTP codes | If SMS OTP enabled | `<sms-api-key>` |
| `SMS_FROM` | Alphanumeric SMS sender ID (up to 11 GSM-7 chars) | No | `Kosice` |
| `SMS_API_URL` | SMS gateway endpoint URL | No | `https://gateway.seven.io/api/sms` |
| `ALERT_EMAIL` | E-mail address notified automatically when an external service (SMS gateway, map tiles) fails; requires `SMTP_*` | No | `ops@example.sk` |
| `AUSEMIO_SUBMIT_URL` | Municipal reporting endpoint (`https://...`; defaults to `https://kosice.ausem.io/public_issues`) | No | `https://kosice.ausem.io/public_issues` |
| `AUSEMIO_LIVE_CONFIRM` | Must equal exact literal `SEND_REAL_REPORTS` to allow enabling real AUSEMIO forwarding in admin | No | `SEND_REAL_REPORTS` |
| `BACKUP_DIR` | Host directory mounted at `/backups` in `backup` | No | `/srv/lighting/backups` |
| `BACKUP_DAYS` | Retention days for `.dump` backups (`lamps-*.csv` are never deleted) | No | `30` |

In production, the backend refuses to start if any `MIGRATION_DB_*`, `BOOTSTRAP_DB_*`, or `DB_ADMIN_*` variable is present in the HTTP container environment. The `migrations` and `first-admin` one-shot containers read `MIGRATION_DB_*` and `BOOTSTRAP_DB_*` respectively.

## Tests, linting, and builds

Run from the repository root:

```sh
# Format check, ESLint (--max-warnings 0), Knip, and unused CSS check
npm run check

# Auto-format files with Prettier
npm run format

# Backend typecheck, unit tests, service-area check, and build
npm --prefix backend run typecheck:tests
npm --prefix backend test
npm --prefix backend run check:service-area
npm --prefix backend run build

# Frontend typecheck, unit tests, and production build
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
```

PostgreSQL integration tests in `backend/tests/integration/*.postgres.test.ts` are skipped unless `DATABASE_TESTS=true`, `DB_HOST=127.0.0.1`, and `DB_NAME` ends with `_test`.

Browser end-to-end tests require PostgreSQL with `pg_trgm` and Chromium (`npx --prefix frontend playwright install chromium`):

```sh
npm --prefix frontend run test:e2e
```

## Main directories

- `backend/` — Express API, Košice boundary check, AUSEMIO client, e-mail OTP service, PostgreSQL migrations, import worker, and tests
- `frontend/apps/public/` — Resident-facing React SPA (map, fault form with draft persistence, e-mail OTP, submission receipt, static SK/EN guides)
- `frontend/apps/admin/` — Separate React SPA for administrators (dashboard, street lamps, import/export, fault history, audit logs, accounts, runtime toggles)
- `frontend/shared/` — Shared base styles and API helpers
- `frontend/nginx/` — Production Nginx templates, security headers, CSP placeholder, and pre-launch access gate
- `database/` — Development init SQL and production PostGIS Dockerfile, role init, least-privilege grants, and backup script
- `scripts/deploy/` — Server setup, release, rollback, database restore, access link, and production smoke test
- `scripts/quality/` — Unused CSS check, Gitleaks secret scan, and Trivy Docker image scan
- `docs/` — Technical documentation (`docs/en/`, `docs/sk/`) and screenshots

## Documentation

- [Architecture](docs/en/architecture.md) — system components, request flow, database schema, and design decisions
- [API reference](docs/en/api.md) — authentication, error formats, rate limits, and all endpoints
- [CI/CD and deployment](docs/en/ci-cd.md) — GitHub Actions pipelines, required secrets, server release flow, and rollback
- [Background jobs and data import](docs/en/background-jobs.md) — lamp import queue, e-mail OTP cleanup, and backups
- [External services](docs/en/external-services.md) — map tiles, SMTP, and optional AUSEMIO forwarding (provider-independent setup)
