# City app simplification — design

Date: 2026-12-21. Status: approved by the owner on 2026-12-21 (including: lamp description and status are not stored; lamp model reduced to ID + coordinates; city admin otherwise unchanged).

## Intent

After meetings with the city (GISPLAN, referát energií) and the Myslava starosta, the project becomes two apps over a shared core. This document covers **only the first one: the Košice city app**, built by simplifying the current repository in place. The Myslava app comes later; shared code is extracted when that work starts.

The city wants a thin front for its existing AUSEMIO form. A resident picks an existing streetlight on a map and reports a fault. The streetlight already has a city ID and coordinates, so the resident is never asked where the pole is. The city staff receive the ID and coordinates inside the report text.

## Goals

- Replace the stored inventory with the city's GISPLAN export (Ťahanovce, 597 usable streetlights) through a repeatable import.
- One short public flow: pick a lamp, fill minimal fields, send.
- Report text carries the lamp ID and coordinates, composed by the backend.
- Email verification can be switched on and off from the admin app.
- A prepared (not yet enabled) path that posts the report to AUSEMIO in the same multipart shape as the public form.

## Non-goals and anti-goals

- No lamp state, type, height, district or any other lamp detail is used, shown or decided anywhere. The app only knows "a lamp with this ID and these coordinates exists".
- No free choice of a map point, no device location, no address suggestions, no QR code, no locality, no "location block".
- No Myslava features, no shared-package refactor, no monorepo restructure now.
- Anti-goal: a real report reaching the city by accident. Live sending stays off unless explicitly enabled.

## Data

Source: `pasportosvetlenia_stoziare_10_2026.csv`. Verified facts: 617 rows, `;` separator, decimal comma, WGS84 in `LAT`/`LON`. `cislo___04` is the pole ID. After removing 20 placeholder rows whose ID is literally `ID`, there are 597 rows with 597 unique IDs (584 numeric, 13 text such as `SOL 001, Aténska`), no duplicate coordinates.

- Old inventory is exported to `backups/legacy-lights-<date>.json` (folder git-ignored) and then deleted from the database. It is kept for the Myslava work. No table references `light_points` by foreign key.
- Import command `import:gisplan <file>`: dry-run by default with a report (imported / skipped / reasons), applies only when confirmed.
- Mapping: `cislo___04` → inventory number, `LAT`/`LON` → coordinates. **Nothing else is imported or stored.** The status column (`stav_ti_34`) and the description (`popis___08`) are ignored; every lamp is shown on the public map. The owner can add fields back later.
- The 20 `ID` placeholder rows are skipped.
- **The lamp model shrinks to inventory number + coordinates.** A migration drops the columns that no longer carry data (`external_id`, `address`, `address_geocoded_at`, `district`, `lamp_type`, `status`), after the backup above exists. Everything that read or wrote them is reworked (see Admin app).

## Public flow

Map → select a lamp → one form: fault type, phone (required), email (code check when enabled), optional description, up to 5 files, consent. Resumable local drafts and the result page stay.

Removed: locality field, location block, manual and device location, address suggestions, service-area check for manual points.

## What goes to AUSEMIO

The client sends only the lamp id. The backend looks up the inventory number and coordinates and composes:

```
<resident's text, if any>

— Automaticky doplnené aplikáciou —
ID stožiara: 20557
Súradnice: 48.743176, 21.267890
```

Sent: `properties[vyber_sluzby]=2`, `properties[detail_decription]`, `properties[typ_poruchy]` (plus `properties[iny_druh_poruchy]` for `Q99`), `properties[tel_cislo]`, `files[]`, `email`, `locale`. Not sent: locality, location block, `location[...]`, `asset`.

Composing on the backend keeps the ID and coordinates tamper-proof and means the local test sink stores exactly what would be sent.

## Email verification switch

Today the flag lives in `.env` and is read once at startup. It moves to an `app_settings` table, edited from the existing admin settings page and read by the backend at request time (short cache). The Resend key stays in the environment; enabling without a key is refused. The config rule that `local-persistence` requires verification is removed.

## AUSEMIO sending

A new submission mode, off by default, with a dry-run variant that builds the exact multipart body and records it without any network call. Live sending is enabled only by the owner for a deliberate test at a real lamp.

Known unknowns, resolved only by that first real send or by asking the city: whether the server accepts a report without locality (the public client marks it required), and whether it demands an XSRF token. The public form's wire format was read from its client code on 2026-12-21; nothing was submitted.

## Admin app

The city admin is **not otherwise changed**: dashboard, fault-report, analytics and log pages stay as they are. Two things change:

1. The settings page gets the email-verification switch.
2. The whole lamp cycle is reworked for the smaller model: list and search, add, delete, import and export (CSV/JSON/GeoJSON), and the audit/history that records lamp changes. No status, district, type or address fields, columns or filters remain, and import/export carry only inventory number and coordinates. Backend code that depended on the removed columns (address geocoding, address provider, report address proof, seed data, status-based map or dashboard logic, and their tests) is removed or simplified with it.

## Approaches considered

1. **Simplify this repository in place, extract shared code later (chosen).** Least risk, smallest change, nothing speculative.
2. Restructure into a monorepo with shared package now. Cleaner end state, but a large refactor before the second app's requirements are even settled.
3. Long-lived branches per app. Rejected: they drift apart and double every fix.

## Order of work

1. Data: backup, delete, CSV adapter, import.
2. Backend description composer and payload; public flow simplification.
3. Email verification switch.
4. AUSEMIO dry-run mode, then the guarded live mode.
5. Lamp cycle in the admin app (list, add, delete, import, export, audit) on the reduced model; removal of code that used the dropped columns.

Note: step 1 already needs the reduced model, so the column-dropping migration and the backend lamp code it breaks are done together with step 1, not left to step 5; step 5 is the admin UI side.

## Left to the builder

Exact table and column names for `app_settings`, import report format, test layout, and the visual form layout, within the existing conventions.
