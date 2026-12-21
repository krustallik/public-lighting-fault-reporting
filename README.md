# Public lighting fault reporting

A full-stack web application for finding public streetlights in Košice and preparing a service-2 / VO fault report. It combines an interactive map of the city's lamp inventory, a public reporting flow where a resident taps a lamp, and an authenticated administration workspace.

> **Project status:** thesis / production-like project. By default the report receiver records only approved fault metadata in the application's PostgreSQL database (`local-persistence`). A guarded AUSEMIO submitter exists (`ausemio-dry-run` logs a masked copy and sends nothing; `ausemio-live` is refused unless `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS` is set deliberately) and has **never been run against the real city form**. Nothing here constitutes official city acceptance. Email verification (an admin switch), provider credentials and deployment settings are environment-gated.

## Screenshots

These are browser captures from a disposable local Docker stack. The map used OpenStreetMap development tiles and synthetic inventory; the admin table contains 48 generated demo records. The form captures show synthetic placeholder contact details and a browser-local sample attachment; no report was submitted. No owner inventory or personal data was used, and Resend, CARTO, and AUSEMIO were not called. (The screenshots predate the lamp-only simplification: the current form has no locality or address step and the admin inventory shows only the pole ID and coordinates.) The public app uses its built-in English locale. Admin labels in the two admin captures were translated in-browser for presentation; the admin app itself currently presents Slovak labels.

| Public map | Report form — fault details |
| --- | --- |
| ![English public map with synthetic streetlight markers](docs/images/public-map-demo.png) | ![English report form with synthetic Košice location and fault details](docs/images/public-report-details-demo.png) |
| **Report form — contact and attachment** | **Admin dashboard — English presentation translation** |
| ![English report form contact step with a sample attachment](docs/images/public-report-contact-demo.png) | ![Admin dashboard with synthetic inventory, shown with English presentation labels](docs/images/admin-dashboard-demo.png) |
| **Admin inventory — English presentation translation** | |
| ![Admin inventory table with 48 synthetic records, shown with English presentation labels](docs/images/admin-inventory-demo.png) | |

## What is implemented

- Public Košice map with clustered lamps from the city inventory (GISPLAN export: ID + coordinates only), device-location recentering, and Slovak/English UI. A resident reports a fault by tapping a lamp; arbitrary map points are not reportable.
- Service-2 / VO reporting form with the fault type, a required telephone, optional description and up to 5 attachments, resumable local drafts, and operator-only recurrence context. The AUSEMIO description carries the pole ID and coordinates in an automatic block; locality and location block are never sent.
- Admin authentication using HTTP-only access/refresh cookies; lamp search, sorting, pagination, create/update/delete, a 3-column import/export (`inventory_number, latitude, longitude`), an email-verification switch under *Nastavenia*, and audit/history views.
- PostgreSQL/PostGIS-backed inventory and privacy-limited fault history. Permanent fault history contains metadata only; it excludes contact details, free text, attachments, IP addresses, and user identifiers.
- Optional Resend email OTP, switched on/off at runtime by an administrator (the `EMAIL_VERIFICATION_ENABLED` variable is only the initial default; enabling needs a Resend key); CARTO production basemaps. These providers were **not** called during this portfolio preparation.
- Geocoding and address suggestions (Geoapify, Nominatim) were removed: a lamp is identified by its inventory ID and coordinates only.
- A guarded AUSEMIO submitter (`backend/src/integrations/ausemio/ausemioSubmitter.ts`) with `ausemio-dry-run` / `ausemio-live` modes; see the integration boundary document.

See [architecture and data flows](docs/portfolio/architecture.md), [fault history and privacy model](docs/fault-history.md), [email verification](docs/email-verification.md), and the [AUSEMIO contract evidence](docs/research/ausemio/contract-audit.md).

## Technology

| Area | Technologies |
| --- | --- |
| Public and admin applications | React 18, TypeScript, Vite, React Router, Leaflet, React Hook Form, Zod |
| API | Node.js, TypeScript (ESM/NodeNext), Express |
| Database | PostgreSQL 16, PostGIS, versioned SQL migrations |
| Infrastructure | Docker Compose, separate production static app images, Nginx reverse proxy, private Docker networks |
| Verification | Vitest, Testing Library, Playwright, disposable PostgreSQL/PostGIS integration tests, GitHub Actions |

## Architecture

```mermaid
flowchart LR
  Citizen[Public browser] --> Public[Public React app]
  Operator[Admin browser] --> Admin[Admin React app]
  Public -->|same-origin API| Edge[Nginx edge in production]
  Admin -->|same-origin API and HTTP-only session cookies| Edge
  Edge --> API[Express API]
  Public -->|map tiles| Tiles[CARTO in production; dev provider locally]
  API --> DB[(PostgreSQL + PostGIS)]
  API -. optional email OTP .-> Mail[Resend]
  DB --> Inventory[Lamps, admin sessions, settings, import and audit data]
  DB --> History[Anonymous service-2 fault metadata]
  API -. ausemio-live only, explicitly confirmed .-> Ausemio[AUSEMIO public form]
```

Production and development topologies differ: the root Compose file is a loopback-bound Vite/API/database developer stack; `docker-compose.production.yml` builds separate static public/admin images and routes approved hosts through Nginx to a private API and database. The diagram and network boundaries are described in [architecture.md](docs/portfolio/architecture.md).

## Run a local demo

The repository has a development Compose stack. A safe synthetic demo recipe, including a loopback-only Compose overlay and an opt-in seed that refuses non-demo databases, is in [Local portfolio demo](docs/portfolio/demo-guide.md).

The root `docker-compose.yml` is **development only**. It uses fixed container names and a persistent `pgdata` volume; inspect existing containers and volumes before starting it. Do not run `docker compose down -v` unless you have positively identified the exact disposable volume and intend to delete it.

The migration chain requires `pg_trgm` to be installed by a database administrator before migration `0006` runs. This is a documented setup prerequisite; the migration intentionally fails rather than creating that extension itself. The demo guide shows the local-only command.

## Configuration boundaries

Copy `.env.example` only when you need a new local development config. Do not overwrite an existing `.env`. The template keeps live providers off by default.

| Setting | Default / purpose |
| --- | --- |
| `EMAIL_VERIFICATION_ENABLED` | `false`; only the **initial** value. After the first start an administrator switches verification in the admin *Nastavenia* page (stored in `app_settings`). Switching on needs `RESEND_API_KEY`. |
| `REPORT_SUBMISSION_MODE` | `disabled`, `local-persistence` (metadata only), `ausemio-dry-run` (builds the real payload, logs a masked copy, sends nothing) or `ausemio-live`. |
| `AUSEMIO_SUBMIT_URL` | Defaults to `https://kosice.ausem.io/public_issues`; https only. |
| `AUSEMIO_LIVE_CONFIRM` | Must equal `SEND_REAL_REPORTS` for `ausemio-live`, otherwise the configuration does not load. Never set it in tests, CI or demos. |
| `VITE_MAP_TILE_PROVIDER` | `disabled` in the template; `dev-osm` is development-only. Production builds use an approved CARTO public key. |

Provider credentials belong only in the appropriate local secret store or server-side secret files. Never put secrets in Git or `VITE_*` variables (except the deliberately public, domain-restricted CARTO tile key).

## Tests and builds

Run commands from the relevant package directory:

```powershell
cd frontend
npm ci
npm run typecheck
npm test
npm run coverage
$env:VITE_CARTO_PUBLIC_KEY = 'synthetic-build-only'
npm run build
Remove-Item Env:\VITE_CARTO_PUBLIC_KEY
```

```powershell
cd backend
npm ci
npm run typecheck:tests
npm test
npm run coverage
npm run build
```

Vitest enforces **at least 85% lines and 85% branches separately in each frontend and backend project**. PostgreSQL persistence and concurrency suites require their documented explicit opt-in flags and disposable databases. Browser E2E requires the repository's egress-isolation harness; do not run provider-facing browser scenarios outside that containment. CI job definitions and release gates are in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) and [`.github/workflows/deploy-production.yml`](.github/workflows/deploy-production.yml).

The frontend build-boundary check requires a public CARTO build value; the placeholder above is embedded only in ignored local build output, and no provider request is made by the build. The repository also contains a 50,000-record synthetic inventory performance study. Its measurements are specific to the documented local test host and are not a VPS capacity promise: [inventory performance evidence](docs/performance/inventory-50k.md).

## Project layout

```text
frontend/apps/public/       Public map and report flow
frontend/apps/admin/        Admin authentication and inventory workspace
frontend/shared/            Shared browser contracts and UI utilities
backend/src/routes/         HTTP route mounting and API boundaries
backend/src/controllers/    Request/response handling
backend/src/services/       Inventory, auth, import/export, and report logic
backend/src/db/             PostgreSQL access, migration runner, SQL migrations
database/production/        Production database role/grant procedures
scripts/production/         Release guards, deployment, topology checks
docs/portfolio/             Architecture and safe demo instructions
docs/deployment/            Production topology and operational gates
docs/research/              External contract and project evidence
```

## Status and limitations

- A local-persistence or dry-run report is an application database record, **not** a report delivered to or accepted by the city.
- The AUSEMIO submitter is unproven: whether the city form accepts a report without a locality, and whether it needs an XSRF token, will only be known after a first supervised real send. Service 16 / CSS is out of scope.
- The city lamp list comes from a GISPLAN export imported with `npm run import:gisplan -- <file.csv>` (dry check by default; `--apply --replace` writes). Run `npm run lights:backup-legacy` first: migration `0008` dropped the old address/district/type/status columns.
- Email OTP and provider delivery require explicit configuration and external account/domain gates. No real provider delivery was performed for the screenshots.
- The repository includes a production release workflow, but a green CI run or healthy local containers alone does not prove that the current hosted release is reachable or operational. This documentation pass does not claim a public demo or verify city acceptance.
- Operational backup/restore, monitoring, legal/privacy approval, provider account validity, and live external integration remain distinct release concerns. See [production release and deployment boundary](docs/deployment/production-release.md).

## Portfolio notes

This project demonstrates full-stack TypeScript, API/database integration, geospatial modeling, authenticated admin workflows, safe data import/export, privacy-aware persistence, automated testing, Docker, and a gated release pipeline. It is suitable for junior/graduate full-stack, backend, or platform-oriented interviews. A technical discussion can focus on PostGIS coordinate validation, OTP race handling, import idempotency, privacy-limited reporting, and why the AUSEMIO connector is guarded by a dry-run default and an explicit live confirmation.
