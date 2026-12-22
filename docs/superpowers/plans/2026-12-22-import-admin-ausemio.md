# Import, AUSEMIO switch and admin UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. The owner asked for no subagents. Steps use checkbox syntax.

**Goal:** a lamp import that reads whatever the city sends and reports truthfully what it did, a safe admin switch for sending reports to AUSEMIO, and a readable admin UI in both themes. Stops at screenshots for the owner's approval; CI/CD is a separate, later plan.

**Spec:** approved in chat on 2026-12-22; the constraints below are its record.

## Global Constraints

- UI copy is Slovak; no English text may reach the admin or the resident in the Slovak UI.
- The city's CSV and its data never enter git (public repository). Fixtures are synthetic.
- AUSEMIO forwarding is **off by default**; turning it on takes two confirmations; nothing is ever sent to the real service while developing or testing (fake fetch or `.invalid` URL only).
- The university pipeline is removed later with the new CI/CD, not in this plan. No map password.
- Commits on branch `city-import-admin-ausemio`, no push, no attribution lines.

## Review Focus

- Swapped or zero coordinates: rejected with a reason, not imported silently.
- "Update existing" stays checked across preview paging and sorting.
- Forwarding fails, resident presses submit again: it is sent again, never shown as success without sending.
- Switch flipped while a resident has the form open: no personal data goes to the city unless the form said so.
- Our own export re-imported with update on: every row "unchanged".

---

### Task 1: Remove dead settings
- [ ] Delete `GEOAPIFY_*`, `ADDRESS_IP_*`, `NOMINATIM_BASE_URL|USER_AGENT|ACCEPT_LANGUAGE|MIN_INTERVAL_MS`, `AUSEMIO_BASE_URL|API_KEY|TEST_MODE|LOCALE` (and the unused `config.ausemio` block if nothing reads it) from `.env.example`, `docker-compose.yml`, `scripts/portfolio-demo/create-env.ps1`, local `.env` (back it up to `.local-uat/` first; also drop the old `LOCAL_TEST_MAX_*` lines there).
- [ ] `backend` unit tests green; commit.

### Task 2: Universal import reader
**Files:** create `backend/src/services/importSource/{decode,columns,rows}.ts`; `streetLightsImport.service.ts` and `gisplanImport.ts` use them.
**Produces:** `readImportSource(buffer, filename, mapping?: {number,latitude,longitude}) -> { rows: ParsedImportRow[]; detected: {format, delimiter?, encoding, columns: {number,latitude,longitude}} }`; when columns cannot be found: `ImportColumnsError { columns: string[]; sample: string[][] }` (HTTP 422, code `IMPORT_COLUMNS_UNKNOWN`).
- [ ] Failing tests, then code, for: delimiters `;` `,` tab `|`; UTF-8 with/without BOM, UTF-16 LE/BE, Windows-1250; decimal comma; header aliases ignoring case, accents, spaces, `_-.`; `cislo_v_09`/`cislo_f_10` never taken as the number; manual mapping; JSON array, `{items}`, `{data}`, single object, numeric ids; GeoJSON Point with aliases; blank rows ignored; GISPLAN `ID` placeholder rows are `skip`, not `error`; `0,0` and swapped coordinates are errors; outside Košice is a warning; the existing CLI import keeps working.
- [ ] Commit.

### Task 3: Truthful import results
- [ ] Failing Postgres tests on a disposable PostGIS container, then fixes: update off leaves equal rows `unchanged` (only differing rows `skipped`) in preview and result alike; coordinate tolerance 1e-7 in both; update rows say how far the lamp moves; export CSV/JSON/GeoJSON → re-import = all unchanged; confirm twice, expired preview, update on/off matrix, mixed file; Slovak messages for every worker and parser error.
- [ ] Admin panel: checkbox survives paging/sorting; column pickers on `IMPORT_COLUMNS_UNKNOWN` and a "change columns" link; detected format shown; the disabled confirm button says why.
- [ ] Commit.

### Task 4: AUSEMIO switch
**Produces:** `app_settings` key `ausemio_forwarding_enabled`; `GET|PUT /api/admin/settings/ausemio-forwarding` (`{enabled, allowed, target}`; enabling needs `confirmation: "ODOSLAT"` and `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS`, else 400/409); `GET /api/reports/submission/status` (`{forwarding}`); submit field `forwardingConsent`; submit response `forwarded`.
- [ ] Mode `ausemio-live` is removed; the switch is the only way to send. Dry-run stays.
- [ ] Submitter: XSRF cookie handshake as the public client does, `Accept: application/json`, `redirect: 'manual'` (3xx is a failure), logs only the field names of a JSON error.
- [ ] Forward failure removes that attempt and its history row, so a retry is sent again. Missing consent while on → 409 `REPORT_FORWARDING_CONSENT_REQUIRED`.
- [ ] Public form and result texts follow the status. Admin: two-step dialog and a persistent banner while on; activity log entry.
- [ ] Commit.

### Task 5: Admin UI/UX
- [ ] Short web research (contrast, tables, empty/error states); audit every admin screen and state at 390, 1024 and 1440 px in light and dark; fix; contrast at least 4.5:1 for text.
- [ ] Frontend tests and typecheck green; commit.

### Task 6: Screenshots, then stop
- [ ] Capture every page and state in both themes into `output/admin-screens/` (git-ignored or untracked) and present them. Wait for approval.
