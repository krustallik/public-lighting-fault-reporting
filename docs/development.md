# Development

## Start

`docker compose up -d --build` runs everything, `docker compose run --rm seed` fills an empty database
([README](../README.md#try-it-on-your-computer)). No settings are needed; [`.env.example`](../.env.example) shows what can be
changed, for example the ports.

To see changes of the code at once, run the part you work on outside Docker. You need Node.js 24.

```sh
docker compose up -d backend          # the database and the API
cd frontend
npm ci
npm run dev                           # the map, http://localhost:5173
npm run dev:admin                     # the administration, http://localhost:5174
```

For the backend: `docker compose up -d migrations`, then in `backend` `npm ci` and `npm run dev` with
`DB_NAME=lighting_faults_dev`.

`docker compose down` stops it and keeps the data. With `-v` it also deletes the database.

## Folders

```text
frontend/apps/public     the map and the form
frontend/apps/admin      the administration
frontend/shared          styles and helpers of both
frontend/nginx           the web server of production
frontend/tests           unit, component and browser tests
backend/src              the server, see architecture.md
backend/tests            unit tests and tests with a real database
database/production      roles, rights and copies of the database
database/import-examples example files for the import
scripts/deploy           release, restore, access link
scripts/quality          checks of unused styles, secrets and images
```

## Checks

In the root of the project, after `npm ci` there and in both `backend` and `frontend`:

| Command | Does |
|---|---|
| `npm run format` | puts the code into the common style (Prettier) |
| `npm run check` | style, mistakes (ESLint), files over 300 lines (tests 800), unused code, packages and CSS |
| `scripts/quality/find-secrets.sh` | passwords and keys in the whole history (needs Docker) |
| `scripts/quality/scan-images.sh` | known vulnerabilities in the images (needs Docker) |

## Tests

| Level | Where | Run |
|---|---|---|
| Rules and components | `backend/tests/unit`, `frontend/tests/unit` | `npm run typecheck` (backend: `typecheck:tests`) and `npm test` in the folder |
| Queries, transactions, rights | `backend/tests/integration` | `npm test` with a database, below |
| Both sites in a browser | `frontend/tests/e2e` | `npx playwright install chromium` once, then `npm run test:e2e` |
| Release on an empty server | `scripts/deploy/smoke-test.sh` | on Linux with Docker |

Without a database the integration tests are skipped. They delete data, so they accept only a database on this computer whose
name ends with `_test`:

```sh
docker run -d --name lighting-tests -p 127.0.0.1:5433:5432 -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test \
  -e POSTGRES_DB=lighting_test postgis/postgis:16-3.6
docker exec lighting-tests psql -U test -d lighting_test -c "CREATE EXTENSION IF NOT EXISTS pg_trgm"
export DB_HOST=127.0.0.1 DB_PORT=5433 DB_USER=test DB_PASSWORD=test DB_NAME=lighting_test DATABASE_TESTS=true
cd backend && npm run db:migrate && npm test
```

The browser tests use the same variables and create their own database `lighting_e2e_test`. No test contacts AUSEMIO, a mail
server or a map server.

## On GitHub

[`ci.yml`](../.github/workflows/ci.yml) runs for every pull request: `quality`, `frontend`, `backend`, `browser`, `release`.
After a merge the same checks run again and `deploy` releases the version. [`security.yml`](../.github/workflows/security.yml)
looks for known vulnerabilities every Monday, and Dependabot offers updates once a month
([what to do with them](maintenance.md#regular-care)).

## How to

**Change the database.** Add `backend/src/db/migrations/<next number>_<name>.sql`. Add a new table or its rights to
`database/production/grant-application-roles.sql`, otherwise the server may not use it. Applied migrations are protected by a
checksum and must not change.

**Add a text or a language to the public site.** `frontend/apps/public/src/i18n/messages`; TypeScript reports a missing one.

**Change the kinds of faults.** They are codes of the AUSEMIO form: `backend/src/config/ausemioForm.ts`,
`frontend/apps/public/src/config/ausemioForm.ts`, their names in `messages` and in
`frontend/apps/admin/src/utils/faultTypeLabels.ts`.

**Use it for another city.** Host names, map, mail and the address of AUSEMIO are settings. In the code belong to Košice:
the boundary (`backend/src/data/service-area` and its generator `npm run generate:service-area`), the extent of the map
(`kosiceMapBounds.ts`), the link to the privacy notice (`externalLinks.ts`), the texts, and the fields of the form.
