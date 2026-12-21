# Handoff — city app simplification (saved 2026-12-21, work stopped for a PC restart)

Branch: `city-app-simplification` (from `master`, base `ebd9007`). **Nothing is committed** (the owner has not asked for a commit); all work is in the working tree. Do not lose it: do not `git clean`, `git checkout .` or `git stash drop`.

- Spec: `docs/superpowers/specs/2026-12-21-city-app-simplification-design.md`
- Plan: `docs/superpowers/plans/2026-12-21-city-app-simplification.md` (10 tasks)
- Ledger with every ruling: `.superpowers/sdd/2026-12-21-city-app-simplification/progress.md` (git-ignored; read the `Ruling:` lines)
- Briefs per task: same folder, `task-N-brief.md`

## How to resume
Open a session in `D:\public-lighting-fault-reporting`, say: "Continue the plan from the ledger, Task 5" (skill `superpowers:executing-plans`). The ledger lists Tasks 1–4 as complete. Task 5 was started (`task-start` run, brief exists) but **no Task 5 code has been written yet**.

Helper scripts (run from the repo root, bash):
```
S="/c/Users/wowan/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/rpm/56507efc/456913a5/plugin_01JETPTMWTgidsotmEhVkQTG/skills"
P="D:/public-lighting-fault-reporting/docs/superpowers/plans/2026-12-21-city-app-simplification.md"
bash "$S/executing-plans/scripts/task-start" "$P" N
bash "$S/executing-plans/scripts/task-done"  "$P" N ebd9007808913f177d9b4b6e01dcb60a23755186 -- bash -c "cd backend && npx vitest run"
```
(If the plugin path changed after the restart, locate the `executing-plans/scripts` folder again.)

## Done (Tasks 1–4), backend only
1. **Reduced lamp model.** Migration `0008_reduce_light_points.sql` drops `external_id, address, address_geocoded_at, district, lamp_type, status` from `light_points` and makes `fault_report_history.locality` nullable. `backupLegacyLights.ts` + `npm run lights:backup-legacy` export the old lamps to `backups/legacy-lights-<date>.json` (folder git-ignored; **run it before applying 0008 to any real DB**). `seed.sql`, migration version lists (0001..0008), `lightPoints.service.ts`, `types/lightPoint.ts` reduced.
2. **GISPLAN import.** `services/gisplanImport.ts` (`parseGisplanCsv`, `importGisplanLamps`), CLI `npm run import:gisplan -- <file.csv> [--apply] [--replace --backup <file>]` (dry run by default; `--replace` refuses without a backup file). Verified on the real CSV: 597 lamps (584 numeric + 13 text IDs), 20 skipped `placeholder_id`.
3. **Admin lamp cycle.** Import parser/worker SQL, export (CSV is exactly `inventory_number,latitude,longitude`), list/filters/analytics reduced to ID + coordinates; `/filter-options` route removed; geocoding service/script/types/config block removed. Many Postgres integration tests rewritten.
4. **Report text + multipart.** `composeCityReportDescription` and `buildVoMultipart` (`integrations/ausemio/buildVoMultipart.ts`). Deleted the never-mounted legacy report pipeline (`reports.service`, controller, routes, `aussemio.service`, `ausemioMapper`, etc.).

State at stop: `cd backend && npx vitest run` green (unit); `npx tsc --noEmit` and `npx tsc -p tsconfig.test.json` clean. One known load flake: `tests/unit/operations.test.ts` ("rejects every production operations command") can time out when the PC is busy; passes alone.

## Remaining (Tasks 5–10)
- **T5** Lamp-id-only submit route (`routes/ausemioTest.routes.ts`, `voSubmissionBoundary.ts`, `faultReportHistory.service.ts`, `domain/reportTarget.ts`, `config/ausemioMapping.ts`/`ausemioFormOptions.ts`); delete the address-suggestion/Geoapify/localities stack (`reportAddressProof`, `reportAddressSuggestion.service`, `geoapifyAddressProvider`, `config/addressProvider`, `reportAddressSuggestion.routes`, `addressIpLimiter`, `lightPointAddressRepository`, generated localities) and their wiring in `app.ts` and Geoapify assertions in `config/index.ts`; history `locality` written as NULL. Tests per the plan; old fields must give 400; lamp deleted before submit → 404-style error, no history row.
- **T6** Public frontend: one short form (`ReportFormPage.tsx`, 1655 lines — remove, don't rewrite); old local drafts must not crash.
- **T7** Admin lamp UI on the reduced model (the admin app still calls the removed `/filter-options` and the old columns — broken until this task).
- **T8** `app_settings` migration `0009` + admin switch for email verification (`getEmailVerificationEnabled` / `setEmailVerificationEnabled`; enabling without a Resend key must be refused with 409).
- **T9** `ausemioSubmitter.ts` with modes `ausemio-dry-run` / `ausemio-live` (live requires `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS`; never in tests/CI).
- **T10** Docs + full verification (`cd backend && npm test && npx tsc --noEmit`; `cd frontend && npm test && npm run typecheck && npm run build:public && npm run build:admin`; Playwright e2e if possible).
- Then: whole-branch self-review (no subagent), one fix pass for important findings, final message with "Rulings I made" and "Deferred minors", delete `.superpowers/sdd/...`, then `superpowers:finishing-a-development-branch`.

## Not verified (be honest in the final report)
- **No Postgres/PostGIS tests have been run** (local PG 17 has no PostGIS; Docker Desktop was off). Migration 0008, the import worker SQL, and every `*.postgres.test.ts` rewrite are typechecked only. To run them: start Docker Desktop, use the disposable PostGIS DB from `docs/portfolio/demo-guide.md`, set `P3_POSTGRES_INTEGRATION=true`. Do not touch the dev `pgdata` volume, do not run `docker compose down -v`, do not overwrite `.env`.
- Nothing was ever sent to the real AUSEMIO. Unknown until a real send: whether the server accepts a report without locality and whether it needs an XSRF token (ask the city or test once with the owner's consent).
- Playwright e2e and the live send were not run.

## Fixed decisions (owner)
Locality never sent; phone required; email required; email verification switchable in admin; lamp status ignored, all 597 lamps shown; `popis___08` not stored; description optional, auto block appended (ID + coordinates, no type/height); files allowed (max 5), no QR; old lamps backed up outside the DB (needed later for the Myslava app); real AUSEMIO sending off by default; **do not commit or push unless the owner asks.**

Related memory: `two-app-split-city-and-myslava.md`, `ausemio-public-form-wire-format.md` in the Claude memory folder.
