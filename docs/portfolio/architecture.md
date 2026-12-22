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
    Proxy[Reverse proxy of the server: HTTPS]
    Nginx[Nginx: public site, admin site, same-origin /api]
    API[Express API container]
    DB[(PostgreSQL 16 + PostGIS volume)]
    Proxy --> Nginx
    Nginx --> API
    API --> DB
  end

  PublicUI -->|HTTPS| Proxy
  AdminUI -->|HTTPS + HTTP-only auth cookies| Proxy
  PublicUI -. map tile requests .-> Tiles[OpenStreetMap or CARTO]
  API -. optional OTP, when enabled .-> Resend[Resend email API]
  API -. off until an administrator switches it on .-> AUSEMIO[AUSEMIO public form]
```

Production has one Nginx image with both built sites; it picks the site by host name and passes `/api` to the backend. PostgreSQL, Express and Nginx are not published on the host in `docker-compose.production.yml`: the server's reverse proxy reaches Nginx through a Docker network. An optional public CARTO key is part of the map build and must be restricted at the provider.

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
- **AUSEMIO:** reachable only through the guarded submitter, after an administrator switches sending on in the admin settings of a server that has `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS`; never exercised against the real form to date.

## Data boundary

PostgreSQL holds the lighting inventory, admin accounts/sessions, import/audit records, optional verification digests, and metadata-only report history. The fault-history table is deliberately separate from the original report form payload. Schema details and retention limits are documented in [fault-history.md](../fault-history.md) and [email-verification.md](../email-verification.md).

## Build, CI, and release boundary

GitHub Actions runs frontend, backend (with PostgreSQL), browser and release checks on every pull request into `master`; after the merge they run again and the commit is released over SSH with a key that can do nothing else. See [deployment](../deployment.md).
