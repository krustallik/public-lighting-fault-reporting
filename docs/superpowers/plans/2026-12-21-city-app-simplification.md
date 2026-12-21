# City app simplification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the current app into the minimal Košice city app: a lamp is only an ID plus coordinates, a resident picks a lamp and reports a fault in one short form, and the backend composes the AUSEMIO report text.

**Architecture:** Shrink the `light_points` model first (backup, migration, GISPLAN import, backend lamp cycle), then replace the report pipeline with a lamp-id-only payload and a pure AUSEMIO multipart builder, then simplify the public form and admin lamp UI, then add the email-verification switch (DB setting) and a guarded AUSEMIO submitter (dry-run first).

**Tech Stack:** Node/TypeScript ESM (NodeNext), Express, PostgreSQL 16 + PostGIS, Vitest; React 18 + Vite + Zod + react-hook-form; Playwright for e2e.

**Spec:** `docs/superpowers/specs/2026-12-21-city-app-simplification-design.md`

## Global Constraints

- A lamp stores **only** `inventory_number` and `geom` (coordinates). Columns `external_id`, `address`, `address_geocoded_at`, `district`, `lamp_type`, `status` are dropped. The source status (`stav_ti_34`) and description (`popis___08`) are never imported or shown; every imported lamp is shown on the public map.
- GISPLAN source: `;` separator, decimal comma, UTF-8 with BOM, WGS84 `LAT`/`LON`, pole ID in `cislo___04`. Rows whose `cislo___04` is literally `ID` are skipped. The real file (`C:\Users\wowan\Desktop\stoziare_VO_kosice_sidlisko_tahanovce\pasportosvetlenia_stoziare_10_2026.csv`, outside the repo) must yield **597** rows: 584 numeric IDs, 13 text IDs such as `SOL 001, Aténska`.
- Old inventory is exported to `backups/legacy-lights-<YYYY-MM-DD>.json` (folder git-ignored) before any column is dropped or row deleted.
- Report text composed on the backend, exactly (resident text first, omitted block separator when no text):
  ```
  <resident text>

  — Automaticky doplnené aplikáciou —
  ID stožiara: <inventory_number>
  Súradnice: <lat 6 decimals>, <lon 6 decimals>
  ```
  Coordinates use a dot, six decimals, e.g. `48.743176, 21.267890`.
- Sent to AUSEMIO: `properties[vyber_sluzby]=2`, `properties[detail_decription]`, `properties[typ_poruchy]` (plus `properties[iny_druh_poruchy]` only for `Q99`), `properties[tel_cislo]` (required), `files[]` (max 5), `email`, `locale`. **Not sent:** locality, `lokalizacia_blok`, `location[...]`, `asset`.
- Real AUSEMIO sending is off by default and never happens in tests, dry-run, or CI.
- Do not run `docker compose down -v`; do not overwrite `.env`; do not commit `backups/`.
- Backend tests: `cd backend && npm test` (Vitest, `tests/**/*.test.ts`; `*.postgres.test.ts` need the disposable PostGIS database described in `docs/portfolio/demo-guide.md` and `backend/tests/e2e-support/`). Frontend: `cd frontend && npm test` and `npm run typecheck`. Path aliases: `@/` = public src, `@admin/` = admin src, `@shared/`.
- Do not commit or push unless the owner asks; report what changed at the end of each task instead.

## Review Focus

1. A text pole ID with a comma and spaces (`SOL 001, Aténska`) survives import, DB, CSV/JSON export and the report text unchanged.
2. Importing the same CSV twice is idempotent: no duplicates, second run reports everything unchanged.
3. Resident description that is empty, whitespace-only, very long, or already contains the auto block: output has the auto block exactly once.
4. Lamp deleted between selection and submit: clean 404-style error, no crash, no history row.
5. Toggling email verification off while a resident holds an unconsumed intent, and enabling it without a Resend key (must be refused).
6. A resident's saved local draft from the old form (with locality / manual target fields) must not crash the new form.

---

### Task 1: Legacy backup, reduced lamp model, migration

**Files:**
- Create: `backend/src/scripts/backupLegacyLights.ts`, `backend/src/db/migrations/0008_reduce_light_points.sql`
- Modify: `backend/package.json` (script `lights:backup-legacy`), `.gitignore` (add `/backups/`), `backend/src/types/lightPoint.ts`, `backend/src/services/lightPoints.service.ts`, `database/schema.sql`, `database/seed.sql`, `backend/src/scripts/seedDevelopment.ts`
- Test: `backend/tests/unit/backupLegacyLights.test.ts`, `backend/tests/integration/p3Migrations.postgres.test.ts`, `backend/tests/integration/p3Persistence.postgres.test.ts`

**Interfaces:**
- Produces: `LightPointRow { id: number; inventory_number: string; latitude: string; longitude: string }`; `CreateLightPointInput { inventory_number: string; latitude: number; longitude: number }`; `UpdateLightPointInput = Partial<CreateLightPointInput>`.
- Produces: `exportLegacyLights(client: Pick<PoolClient,'query'>, outDir: string, today: Date): Promise<{ path: string; count: number }>` in `backupLegacyLights.ts`.
- Produces: migration `0008` drops the six columns and the `light_points_status` index, and makes `fault_report_history.locality` nullable (drop `NOT NULL`, relax any check that requires it).

- [ ] **Step 1: Write failing tests.** Unit: `exportLegacyLights` writes `legacy-lights-2026-12-21.json` containing every row with all old columns and returns the count. Integration (`p3Migrations`): after migrating to 0008 the six columns are absent, `light_points` still has `id, inventory_number, geom`, and `fault_report_history.locality` accepts NULL.
- [ ] **Step 2: Run them; expect FAIL** (`npx vitest run tests/unit/backupLegacyLights.test.ts`).
- [ ] **Step 3: Implement** `exportLegacyLights` (read all rows incl. old columns, `ST_Y/ST_X` for coordinates, refuse to overwrite an existing file) and the CLI wrapper `backupLegacyLights.ts` printing path and count. Add the npm script and `.gitignore` entry.
- [ ] **Step 4: Write migration 0008** following the checksum/ledger conventions of `backend/src/db/migrations/0007_admin_activity_identity.sql` and `migrationChecksum.ts`.
- [ ] **Step 5: Reduce the types and `lightPoints.service.ts`** to the new model: remove `ensureLightPointAddress`, `geocodePendingLightPoints`, address enrichment, and the dropped fields from `LIGHT_POINT_COLUMNS`, `safeChangedFields`, `createLightPoint`, `updateLightPoint`. Update `schema.sql`, `seed.sql`, `seedDevelopment.ts` to ID + coordinates.
- [ ] **Step 6: Run** `cd backend && npm test`; fix compile fallout in files that still read dropped fields only if it blocks this task's tests (Task 3 finishes the rest). Expected: Task 1 tests PASS, `npx tsc --noEmit` errors only in files owned by Tasks 3–4.

### Task 2: GISPLAN CSV adapter and import command

**Files:**
- Create: `backend/src/services/gisplanImport.ts`, `backend/src/scripts/importGisplan.ts`
- Modify: `backend/package.json` (script `import:gisplan`)
- Test: `backend/tests/unit/gisplanImport.test.ts`, `backend/tests/integration/gisplanImport.postgres.test.ts`

**Interfaces:**
- Produces: `GisplanLamp { inventoryNumber: string; latitude: number; longitude: number }`
- Produces: `parseGisplanCsv(text: string): { lamps: GisplanLamp[]; skipped: Array<{ row: number; reason: 'placeholder_id' | 'invalid_coordinates' | 'duplicate_id' | 'missing_id' }> }`
- Produces: `importGisplanLamps(client: PoolClient, lamps: GisplanLamp[], opts: { apply: boolean; replace: boolean; backupPath?: string }): Promise<{ created: number; unchanged: number; updated: number; removed: number }>` — `apply:false` is a dry-run that writes nothing; `replace:true` requires an existing `backupPath` file and deletes all other lamps in the same transaction.
- Consumes: `canonicalizeInventoryNumber` from `backend/src/domain/inventoryIdentity.ts`.

- [ ] **Step 1: Write failing unit tests** in `gisplanImport.test.ts`: (a) a two-row inline CSV with BOM, `;`, comma decimals parses to `48.743176…`/`21.267889…`; (b) a `cislo___04=ID` row is skipped as `placeholder_id`; (c) `SOL 001, Aténska` is kept verbatim; (d) a repeated ID reports `duplicate_id`; (e) non-numeric coordinates report `invalid_coordinates`. All status/description columns are ignored (assert the output has only the three fields).
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement `parseGisplanCsv`** reusing the project's quoted-CSV parsing approach from `streetLightsImport.service.ts` (`parseCsvRecords`) but with `;`; extract or export the shared piece rather than copying it.
- [ ] **Step 4: Write failing integration tests**: importing the same lamps twice gives `created: N` then `unchanged: N`; `apply:false` leaves the table untouched; `replace:true` without a backup file throws; with one it removes lamps not in the input.
- [ ] **Step 5: Implement `importGisplanLamps`** and the CLI (`importGisplan.ts <file> [--apply] [--replace]`, dry-run by default, prints the report and the skipped rows). Write an inventory audit event (`inventory_audit_events`) per create like `lightPoints.service.ts` does.
- [ ] **Step 6: Run** unit and integration tests; PASS. Then run the CLI in dry-run on the real file and confirm `597` lamps and `20` skipped `placeholder_id`.

### Task 3: Backend lamp cycle on the reduced model

**Files:**
- Modify: `backend/src/services/streetLightsImport.service.ts` (`ALLOWED_FIELDS`, `ImportPayload`, `parseRecord`), `backend/src/services/importQueueWorker.service.ts`, `backend/src/services/streetLightsExport.service.ts`, `backend/src/services/adminStreetLights.service.ts` (drop `getStreetLightFilterOptions`/status & district filters), `backend/src/services/adminStreetLightsFilters.ts` (remove `matchingInventoryStatuses`), `backend/src/controllers/adminStreetLights.controller.ts`, `backend/src/services/adminReportAnalytics.service.ts`, `backend/src/db/migrationPreflight.ts` (only if it still reads dropped columns), `database/import-examples/*`
- Delete: `backend/src/services/geocoding.service.ts`, `backend/src/services/lightPointAddressRepository.ts`, `backend/src/scripts/geocodeLightPoints.ts`, `backend/src/types/geocoding.ts`, their tests (`geocodingService.test.ts`, `lightPointAddressRepository.test.ts`), the `geocode:points` npm script, and the `geocoding` block in `backend/src/config/index.ts`
- Test: `backend/tests/unit/importParsing.test.ts`, `streetLightsExport.test.ts`, `adminStreetLights.service.test.ts`, `adminStreetLightsController.test.ts`, `adminReportAnalytics.service.test.ts`, `backend/tests/integration/p3Export.postgres.test.ts`, `publicAdminApi.postgres.test.ts`, `backend/tests/performance/inventory50k.fixtures.ts`

**Interfaces:**
- Produces: import/export file shape `{ inventory_number, latitude, longitude }` for CSV, JSON and GeoJSON (Point). Extra columns in an uploaded file are ignored, not errors.
- Produces: `ListStreetLightsQuery` with only `search`, pagination and sort on `inventory_number`.

- [ ] **Step 1: Update the failing tests first**: importing a file with extra `address,district,lamp_type,status` columns creates lamps from ID + coordinates only; export CSV contains exactly `inventory_number,latitude,longitude` and quotes `SOL 001, Aténska` correctly (Review Focus 1); list query rejects/ignores removed filters.
- [ ] **Step 2: Run backend tests; expect FAIL in these files.**
- [ ] **Step 3: Implement** the reductions listed under Files, removing dead code rather than stubbing it. `adminReportAnalytics.service.ts` keeps working without district/address (check what it joined on).
- [ ] **Step 4: Run** `cd backend && npm test && npx tsc --noEmit`. Expected: PASS; remaining type errors only in report-pipeline files (Task 4–5).

### Task 4: Report description composer and AUSEMIO multipart builder

**Files:**
- Modify: `backend/src/utils/reportDetailDescription.ts`
- Create: `backend/src/integrations/ausemio/buildVoMultipart.ts`
- Test: `backend/tests/unit/reportDetailDescription.test.ts`, `backend/tests/unit/buildVoMultipart.test.ts`

**Interfaces:**
- Produces: `composeCityReportDescription(residentText: string | null | undefined, lamp: { inventoryNumber: string; latitude: number; longitude: number }): string` — replaces `appendInteractiveMapDetailSuffix` / `INTERACTIVE_MAP_DETAIL_SUFFIX`.
- Produces: `buildVoMultipart(input: { draft: CanonicalVoReportDraft; lamp: { inventoryNumber: string; latitude: number; longitude: number }; files: Array<{ name: string; type: string; data: Blob }> }): Array<[string, string | Blob]>` in the order: `properties[vyber_sluzby]`, `properties[detail_decription]`, `properties[typ_poruchy]`, `properties[iny_druh_poruchy]` (Q99 only), `properties[tel_cislo]`, `files[]`, `email`, `locale`.
- Consumes: `CanonicalVoReportDraft` from `voSubmissionBoundary.ts` (Task 5 removes `locality`/`locationBlock` from it).

- [ ] **Step 1: Write failing tests** (Review Focus 3): empty/whitespace text → only the auto block; text present → text, blank line, auto block; text already ending in the auto block → block not duplicated; 5,000-character text preserved in full before the block; coordinates formatted `48.743176, 21.267890`; `SOL 001, Aténska` appears unchanged. Builder test: exact key order above, no `lokalizacia_blok`/locality/`location[...]`/`asset` keys, `iny_druh_poruchy` only for `Q99`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement both functions.** Pure, no I/O. Remove the old suffix helper and update its callers.
- [ ] **Step 4: Run; PASS.**

### Task 5: Lamp-id-only submit route and fault history

**Files:**
- Modify: `backend/src/routes/ausemioTest.routes.ts` (`FIELD`, `ALLOWED_FIELDS`, handler), `backend/src/integrations/ausemio/voSubmissionBoundary.ts` (`CanonicalVoReportDraft`, `mapLocalVoFieldsToDraft`), `backend/src/config/ausemioMapping.ts`, `backend/src/config/ausemioFormOptions.ts`, `backend/src/services/faultReportHistory.service.ts`, `backend/src/domain/reportTarget.ts`
- Delete: `backend/src/services/reportAddressProof.ts`, `backend/src/services/reportAddressSuggestion.service.ts`, `backend/src/providers/geoapifyAddressProvider.ts`, `backend/src/config/addressProvider.ts`, `backend/src/routes/reportAddressSuggestion.routes.ts`, `backend/src/security/addressIpLimiter.ts`, `backend/src/config/data/ausemioVoLocalities.generated.ts` and the matching tests; remove their wiring in `backend/src/app.ts` and the Geoapify assertions in `backend/src/config/index.ts` (`assertProductionEnvironment`)
- Test: `ausemioLocalTestSubmit.test.ts`, `voSubmissionBoundary.test.ts`, `faultReportHistory.test.ts`, `reportTarget.test.ts`, `runtimeConfig.test.ts`, `applicationRoutes.test.ts`, `backend/tests/integration/faultReportHistory.postgres.test.ts`, `reportTarget.postgres.test.ts`

**Interfaces:**
- Produces: multipart accepted by `/api/dev/ausemio-test-submit` and `/api/reports/local-submit`: `lightPointId` (positive integer string), `properties[vyber_sluzby]`, `properties[detail_decription]` (optional), `properties[typ_poruchy]`, `properties[iny_druh_poruchy]`, `properties[tel_cislo]` (required), `email`, `locale`, `submissionAttemptId`, `emailVerificationIntentId`/`emailVerificationToken` (when verification is on), `files[]`.
- Produces: `ResolvedReportTarget` only of kind `light-point`; `FaultHistorySubmissionInput` without `locality`/`automaticAddress*`/`locationBlockCode`.
- Consumes: `resolveAndValidateReportTarget` (kept for `light-point`; keep the service-area check for lamp coordinates).

- [ ] **Step 1: Write failing tests**: a valid body with `lightPointId` and no locality/block is accepted (200, receipt); missing phone → 400; unknown `lightPointId` or a lamp deleted before submit → 404 mapped to the existing invalid-location error code, no history row (Review Focus 4); any of the old fields (`properties[ulica_miesto_poruchy_lokalita]`, `reportTarget`, `automaticAddress`) → 400 invalid payload; production config no longer demands Geoapify settings.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** the route/boundary/history/target reductions and remove the address-suggestion stack. Make `fault_report_history.locality` writes `NULL`; keep recurrence context keyed by `light_point_id`.
- [ ] **Step 4: Run** `cd backend && npm test && npx tsc --noEmit`. Expected: all PASS; no references to removed modules (`grep -rn "reportAddressProof\|geoapify\|AUSEMIO_VO_LOCALITIES" backend/src` returns nothing).

### Task 6: Public flow — one short form

**Files:**
- Modify: `frontend/apps/public/src/types/lightPoint.ts` (`LightPointApiRow {id, inventory_number, latitude, longitude}`, `LightPoint {id, inventory_number, latitude, longitude}`), `frontend/apps/public/src/schemas/reportSchema.ts`, `frontend/apps/public/src/utils/buildReportFormData.ts`, `frontend/apps/public/src/utils/reportNavigationTarget.ts`, `frontend/apps/public/src/utils/reportDraftStorage.ts`, `frontend/apps/public/src/pages/ReportFormPage/ReportFormPage.tsx` (1,655 lines: remove, don't rewrite — locality, block, custom/device/manual targets, address suggestions, target confirmation), `frontend/apps/public/src/components/LightPointsMap/*`, `frontend/apps/public/src/utils/lightPointPopup.ts`, `frontend/apps/public/src/i18n/reportFormMessages.ts`, `frontend/apps/public/src/pages/ResultPage/ResultPage.tsx`, `frontend/shared/LightPointStatus.ts` (delete)
- Delete: `components/LocalityCombobox/`, `services/geocodingApi.ts`, `utils/autofillPrecedence.ts`, `utils/localitySearch.ts`, `config/data/ausemioVoLocalities.generated.ts`, custom/device marker icons, `TargetConfirmationDialog/`, and their tests under `frontend/tests/unit/`
- Test: `frontend/tests/unit/buildReportFormData.test.ts`, `reportSchema.test.ts`, `reportDraftStorage.test.ts`, `ReportFormPage.component.test.tsx`, `MapPage.component.test.tsx`, `LightPointsMap.component.test.tsx`, `frontend/tests/e2e/report-form.spec.ts`, `map-first-flow.spec.ts`

**Interfaces:**
- Produces: `buildReportFormData(values: ReportFormValues, files: File[], locale: ReportFormLocale, lightPointId: number, submissionAttemptId: string): FormData` emitting exactly the multipart in Task 5's Interfaces (no `reportTarget`).
- Produces: `ReportFormValues { faultType: string; otherFaultText?: string; detailDescription?: string; phone: string; email: string; consent: boolean }`.

- [ ] **Step 1: Write failing tests**: `buildReportFormData` emits `lightPointId` and none of the old keys; schema requires `phone` and a `faultType`, no locality; `reportDraftStorage` loads an old-format draft (with `locality`, manual target) without throwing and discards the removed fields (Review Focus 6); `ReportFormPage` reached from a selected lamp renders only the fields in Global Constraints and no address/locality/location-block inputs; map shows every lamp with no status styling.
- [ ] **Step 2: Run `cd frontend && npm test`; expect FAIL in these files.**
- [ ] **Step 3: Implement the removals and reductions**; keep drafts, resumable form, locale switch, file input (max 5), result page, and the email step. The map's only action is "select lamp → report".
- [ ] **Step 4: Run** `cd frontend && npm test && npm run typecheck`. Expected PASS. Update the Playwright specs to the new flow; run `npm run test:e2e` only if the disposable stack from `docs/portfolio/demo-guide.md` is up, otherwise say it was not run.

### Task 7: Admin lamp UI on the reduced model

**Files:**
- Modify: `frontend/apps/admin/src/types/admin.ts`, `frontend/apps/admin/src/schemas/streetLightSchema.ts`, `frontend/apps/admin/src/services/adminApi.ts`, `frontend/apps/admin/src/pages/AdminStreetLightsPage/*`, `AdminStreetLightFormPage/*`, `AdminStreetLightDetailPage/*`, `AdminImportPage/*`, `frontend/apps/admin/src/pages/AdminReportAnalyticsPage/AdminReportAnalyticsPage.tsx`
- Delete: `frontend/apps/admin/src/types/statusLabels.ts`
- Test: `frontend/tests/unit/AdminStreetLightsPage.component.test.tsx`, `AdminStreetLightFormPage.component.test.tsx`, `AdminImportPage.component.test.tsx`, `adminApi.test.ts`, `AdminReportAnalyticsPage.component.test.tsx`, `frontend/tests/e2e/admin-app.spec.ts`

**Interfaces:**
- Consumes: backend list/detail/import/export shapes from Task 3 (`inventory_number`, `latitude`, `longitude` only).

- [ ] **Step 1: Update failing tests**: list shows ID + coordinates only, search by ID; form has two inputs plus ID (no status/district/type/address); import preview accepts the three-column file; export link unchanged.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Leave dashboard, fault-report, logs and layout pages as they are (spec: city admin otherwise unchanged); touch the analytics page only where it read removed fields.
- [ ] **Step 4: Run** `cd frontend && npm test && npm run typecheck`; PASS.

### Task 8: Email-verification switch in the admin settings

**Files:**
- Create: `backend/src/db/migrations/0009_app_settings.sql`, `backend/src/services/appSettings.service.ts`
- Modify: `backend/src/app.ts` (build `EmailVerificationService` whenever a Resend key is configured; check the flag per request), `backend/src/routes/emailVerification.routes.ts` (`createEmailVerificationRouter(isEnabled: () => Promise<boolean>, service)`), `backend/src/routes/ausemioTest.routes.ts` (read the flag per request, not at mount), `backend/src/config/index.ts` (`EMAIL_VERIFICATION_ENABLED` becomes the initial default; drop the rule that `local-persistence` requires verification), `backend/src/routes/adminIntegration.routes.ts` or a new `adminSettings.routes.ts`, `frontend/apps/admin/src/pages/AdminSettingsPage/AdminSettingsPage.tsx`, `frontend/apps/admin/src/services/adminApi.ts`
- Test: `backend/tests/unit/appSettings.service.test.ts`, `emailVerificationRoutes.test.ts`, `runtimeConfig.test.ts`, `backend/tests/integration/emailVerification.postgres.test.ts`, `frontend/tests/unit/AdminSettingsPage.component.test.tsx`, `adminApi.test.ts`

**Interfaces:**
- Produces: `app_settings(key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.
- Produces: `getEmailVerificationEnabled(): Promise<boolean>` (30 s cache, invalidated by the setter) and `setEmailVerificationEnabled(enabled: boolean, opts: { resendConfigured: boolean }): Promise<void>` — throws `AppError(409)` when enabling without a Resend key.
- Produces: admin API `GET /api/admin/settings/email-verification → { enabled: boolean; resendConfigured: boolean }`, `PUT` same path with `{ enabled: boolean }`; `adminApi.getEmailVerificationSetting()` / `adminApi.setEmailVerificationSetting(enabled: boolean)`.
- Consumes: existing public `GET /api/reports/email-verification/status`, which must now reflect the DB flag.

- [ ] **Step 1: Write failing tests** (Review Focus 5): setter refuses enable without a key (409); with the flag off, submit succeeds without an intent; with it on, submit without a valid intent is rejected with `EMAIL_VERIFICATION_REQUIRED`; flipping the flag takes effect within the cache window without restart; an intent created while on and then flag turned off does not crash the submit; admin toggle renders current state and calls PUT.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** the migration, service, routes and settings-page toggle (Slovak labels, matching the existing admin copy).
- [ ] **Step 4: Run** backend and frontend suites; PASS.

### Task 9: Guarded AUSEMIO submitter (dry-run first)

**Files:**
- Create: `backend/src/integrations/ausemio/ausemioSubmitter.ts`
- Modify: `backend/src/config/index.ts` (extend `reportSubmissionMode` to `'disabled' | 'local-persistence' | 'ausemio-dry-run' | 'ausemio-live'`; add `AUSEMIO_SUBMIT_URL` default `https://kosice.ausem.io/public_issues` and `AUSEMIO_LIVE_CONFIRM`), `backend/src/routes/ausemioTest.routes.ts`, `.env.example`, `docs/research/ausemio/vo-integration-boundary.md`
- Test: `backend/tests/unit/ausemioSubmitter.test.ts`, `runtimeConfig.test.ts`

**Interfaces:**
- Produces: `interface AusemioSubmitter { submit(parts: Array<[string, string | Blob]>): Promise<{ ok: boolean; status: number | null; dryRun: boolean }> }`; `createAusemioSubmitter(mode: 'ausemio-dry-run' | 'ausemio-live', cfg: { url: string; liveConfirm?: string }, fetchImpl?: typeof fetch): AusemioSubmitter`.
- Consumes: `buildVoMultipart` (Task 4).

- [ ] **Step 1: Write failing tests** with an injected fake `fetch`: dry-run never calls `fetch` and logs the parts to `integration_logs` with phone and email masked; live without `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS` throws at config load; live with it POSTs multipart to the configured URL once and returns the status; a non-2xx response maps to `ok:false` without throwing the body into logs; production config rejects `ausemio-live` unless explicitly confirmed.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** No XSRF/cookie handling is assumed: the first real send reveals whether the server requires it (spec: known unknown); surface the response status clearly instead of guessing.
- [ ] **Step 4: Run** `cd backend && npm test`; PASS. Manually run a dry-run end to end against the local dev stack and compare the logged keys with the real form's keys listed in Global Constraints.

### Task 10: Docs, examples and final verification

**Files:**
- Modify: `README.md` (inventory model, no Geoapify, new commands), `.env.example`, `docs/portfolio/architecture.md`, `docs/portfolio/demo-guide.md`, `database/import-examples/README.md`

- [ ] **Step 1:** Update the docs to match the shipped behavior; remove claims about locality, address suggestions and lamp status.
- [ ] **Step 2: Run everything:** `cd backend && npm test && npx tsc --noEmit`; `cd frontend && npm test && npm run typecheck && npm run build:public && npm run build:admin`. Expected: all PASS, no build errors.
- [ ] **Step 3: Real-data rehearsal on a disposable database (not production):** `lights:backup-legacy`, then `import:gisplan <real csv> --apply --replace`; confirm 597 lamps and open the public map locally to see them. Report what was run and what could not be (e2e, live send).
