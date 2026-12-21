# Architecture and data flows

This document summarizes the checked-in implementation. It distinguishes local development from production packaging and names provider paths that are optional or intentionally inactive.

## Components

```mermaid
flowchart TB
  subgraph Browser[User device]
    PublicUI[Public React + TypeScript + Leaflet]
    AdminUI[Admin React + TypeScript]
  end

  subgraph Production[VPS production Compose]
    Nginx[Nginx edge: public host, admin host, same-origin /api]
    PublicImage[Public static Nginx image]
    AdminImage[Admin static Nginx image]
    API[Express API container]
    DB[(PostgreSQL 16 + PostGIS volume)]
    Nginx --> PublicImage
    Nginx --> AdminImage
    Nginx --> API
    API --> DB
  end

  PublicUI -->|HTTPS| Nginx
  AdminUI -->|HTTPS + HTTP-only auth cookies| Nginx
  PublicUI -. map tile requests .-> CARTO[CARTO basemap]
  API -. optional OTP, when enabled .-> Resend[Resend email API]
  API -. ausemio-live only, explicitly confirmed .-> AUSEMIO[AUSEMIO public form]
```

Production has separate public/admin static images and a single Nginx ingress. PostgreSQL and Express are not host-published in `docker-compose.production.yml`; private Docker networks connect the services. The public CARTO key is part of the public map build and must be restricted at the provider. The Resend key is a backend-side file secret.

The root `docker-compose.yml` is a different developer topology: PostGIS, Express, and the two Vite development servers are published only on loopback ports. Vite proxies `/api` to the backend. Do not treat that root Compose stack as the production image topology.

## Main request flows

### Public map and lamp selection

1. The public React app loads the lamps (inventory ID + coordinates) from the Express API.
2. Leaflet renders the lamps and requests map tiles directly from the configured tile provider.
3. Tapping a lamp opens the report form for that lamp. The server resolves the lamp by ID from PostgreSQL; its coordinates are never taken from the browser. There are no addresses, localities or arbitrary map points.

### Report form and local persistence

The report form is validated on both client and server. The receiver uses a typed internal service-2 / VO mapping boundary. In `REPORT_SUBMISSION_MODE=local-persistence`, the backend stores only approved metadata in `fault_report_history` and a short-lived opaque retry receipt. Contact details, description, attachment bytes, network identifiers, and OTP values are not permanent report-history fields. Attachments are bounded and discarded by the metadata-only receiver. In the `ausemio-*` modes the multipart is built by `buildVoMultipart` (service 2, fault type, description + automatic pole-ID/coordinates block, phone, files, email, locale) and handed to the guarded submitter: dry-run logs a masked copy to `integration_logs`, live POSTs only with the explicit confirmation.

Recurrence context is calculated for the explicitly selected inventory point and remains operator-facing. See [fault history and privacy](../fault-history.md).

### Admin API

The admin application authenticates through HTTP-only access/refresh cookies. Protected Express routes expose lamp CRUD (ID + coordinates), import batches, streaming exports, audit events, logs, and the runtime email-verification switch (`/api/admin/settings/email-verification`, stored in `app_settings`). PostgreSQL transactions and constraints form the persistence boundary; migration SQL is versioned and checksummed. The admin frontend has its own production build and origin.

### Optional provider paths and excluded path

- **CARTO:** map tiles are requested directly by the browser. The local screenshots use the development OpenStreetMap tile mode, not CARTO.
- **Resend:** email OTP only while the admin switch is on (initial default from `EMAIL_VERIFICATION_ENABLED`, off by default); needs a verified sender/domain and `RESEND_API_KEY`.
- **AUSEMIO:** reachable only through the guarded submitter in `REPORT_SUBMISSION_MODE=ausemio-live` with `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS`; never exercised against the real form to date.

## Data boundary

PostgreSQL holds the lighting inventory, admin accounts/sessions, import/audit records, optional verification digests, and metadata-only report history. The fault-history table is deliberately separate from the original report form payload. Schema details and retention limits are documented in [fault-history.md](../fault-history.md) and [email-verification.md](../email-verification.md).

## Build, CI, and release boundary

GitHub Actions has separate frontend and backend jobs with coverage thresholds, plus SQL/research/dependency evidence and browser E2E under egress isolation. The production deployment workflow is triggered by successful CI for a `master` push and verifies exact repository/SHA/job identity before requesting a forced-command host release. Workflow presence is not evidence that an arbitrary current VPS is reachable, healthy, or receiving official city reports. See [production release notes](../deployment/production-release.md).
