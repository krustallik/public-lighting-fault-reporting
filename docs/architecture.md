# Architecture

| User | Can do | Needs an account |
|---|---|---|
| Resident | See lamps on a map, report a fault of one lamp | No |
| Administrator | Keep, import and export lamps, see reports and logs, change two settings | Yes |
| First administrator | Also change passwords and delete accounts | Yes |

A lamp is a pole number and coordinates, nothing more. A report always belongs to one lamp of the list; a free point on the map
cannot be reported.

## Parts

```mermaid
flowchart LR
  R[Resident's browser] -->|HTTPS| P[Reverse proxy]
  A[Administrator's browser] -->|HTTPS| P
  R -->|map tiles| T[OpenStreetMap or another map]
  subgraph Compose[Docker Compose]
    W[web: Nginx, both sites]
    B[backend: Express API]
    D[(db: PostgreSQL + PostGIS)]
    K[backup: daily copies, lamps after each change]
    W -->|/api| B
    B --> D
    K --> D
  end
  P --> W
  B -. e-mail codes, off .-> M[Mail server]
  B -. reports, off .-> C[AUSEMIO]
```

The map and the administration are two separate applications on two addresses. Residents never download the code of the
administration, and its login cookie never reaches the public site.

## Path of a request

1. The reverse proxy ends HTTPS and adds the visitor's address.
2. Nginx picks the site by host name; an unknown host gets 404. If the site is closed by a secret link, everybody without it
   gets 404 too. Files come from the image, `/api` goes to the backend.
3. The backend checks that this host may use the address, then the session, then the input.
4. A service does the work in a transaction. The answer is JSON; an error has a text and sometimes a `code`.

## Backend: `backend/src`

| Folder | Contents |
|---|---|
| `index.ts`, `app.ts` | Start with background work; building of the API |
| `config` | Settings from the environment, checked at start: with a wrong value the server refuses to run |
| `routes`, `controllers` | Addresses, reading of input, answers |
| `middleware` | Session, hosts, limits, uploads, errors |
| `services` | The work itself. Larger parts have a folder: `importSource` (reading a file), `streetLightsImport` (preview and writing), `faultHistory` (reports), `emailVerification` |
| `integrations/ausemio` | Everything about the city system, and nothing else about it is anywhere else |
| `domain` | Rules without a database: lamp, account, boundary of the city |
| `db` | Connection, transactions, migrations |
| `scripts` | Commands: migrations, first administrator, demo data, boundary of the city |

Every 15 minutes the server deletes old codes and receipts and marks interrupted deliveries. A worker writes confirmed imports.

## Frontend: `frontend/apps`

| Folder | Contents |
|---|---|
| `pages` | One folder for a page, with its own `components` and `hooks` |
| `components` | Shared by more pages |
| `services` | Calls of the API |
| `config` | Map, form of the city, links |
| `i18n` (public) | Texts in Slovak and English |

The map draws lamps in groups that open when zoomed. The form keeps a draft in the browser: a reload, a closed tab or a lost
connection does not delete what was filled in. The draft is deleted after sending, at the latest after 30 days.

Colours, fonts and common parts of the look are in `frontend/shared/styles` and `adminShared.module.css`. Both sites have a light
and a dark theme.
