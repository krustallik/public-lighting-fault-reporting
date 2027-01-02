[English version](../en/architecture.md)

# Architektúra

## Časti systému

V produkcii (`docker-compose.production.yml`) beží aplikácia na jednom Linux serveri za externým reverse proxy:

```
Prehliadač (HTTPS)
  -> Externý reverse proxy (TLS, X-Forwarded-For, externá sieť: proxy)
       -> web (Nginx 1.30, port 8080, pevná IP WEB_IP v sieti internal)
            ├── PUBLIC_HOST  -> statická SPA (/usr/share/nginx/public)
            ├── ADMIN_HOST   -> statická SPA (/usr/share/nginx/admin)
            └── /api/*       -> backend (Express 4, port 5000, internal + egress)
                                   ├── db (PostGIS 16, IBA sieť internal)
                                   ├── SMTP server (e-mailové OTP, ak je nastavené)
                                   └── AUSEMIO endpoint (iba pri zapnutom dvojitom potvrdení)
       backup (PostGIS 16, IBA sieť internal) -> zväzok /backups
```

### Hranice medzi kontajnermi

- `web`: Beží bez root práv (`101:101`) s `cap_drop: [ALL]` a limitom pamäte `256m`. Podľa hlavičky `Host` (`PUBLIC_HOST` / `ADMIN_HOST`) servuje dve samostatné SPA. Požiadavky `/api/*` posiela na `backend:5000` s limitom tela `17m`, zapnutým gzipom a hlavičkami `X-Forwarded-For`/`X-Forwarded-Proto: https`. Neznáme cesty vracajú HTTP `404` cez `/index.html`.
- `backend`: Beží ako používateľ `node` s `cap_drop: [ALL]` a limitom `768m`. Je pripojený do sietí `internal` (k `db` a `web`) a `egress` (iba odchádzajúce spojenia na SMTP a AUSEMIO). Pri štarte overí pripojenie k databáze a kontrolné súčty migrácií (`assertMigrationsCurrent`), skontroluje SHA-256 manifest pre `kosice-city.geojson` a spustí interné procesy na pozadí (front importu svietidiel a čistenie OTP).
- `db`: PostGIS 16 iba v sieti `internal`. V produkcii sú práva rozdelené medzi štyri roly: `postgres` (DBA/zálohy), `lighting_migrator` (vlastník schémy), `lighting_runtime` (HTTP backend) a `lighting_bootstrap` (vytvorenie prvého administrátora).
- `backup`: Spúšťa `database/production/backup.sh watch` iba v sieti `internal` a zapisuje denné zálohy aj snímky svietidiel `lamps-*.csv` do `BACKUP_DIR`.
- Jednorazové kontajnery profilu `tools`: `migrations` (`lighting_migrator`) a `first-admin` (`lighting_bootstrap`).

### Oddelenie frontendov

Verejná časť (`frontend/apps/public/`) a administrácia (`frontend/apps/admin/`) sa kompilujú do samostatných balíkov. Vite plugin (`frontend/scripts/assertFrontendModuleGraph.ts`) zhodí build, ak verejná časť importuje administráciu alebo ak administrácia importuje verejnú časť či `leaflet`. `frontend/scripts/productionBuildConfig.ts` odmietne každú `VITE_*` premennú s názvom pripomínajúcim tajomstvo (`API_KEY`, `SECRET`, `PASSWORD`, `TOKEN`, `PRIVATE_KEY`). Počas Docker buildu `frontend/Dockerfile.production` vytiahne domény mapových dlaždíc s `{z}` a zapíše ich do Nginx `Content-Security-Policy` (`img-src`).

## Priebeh typickej požiadavky: odoslanie hlásenia poruchy

1. V `frontend/apps/public/src/pages/MapPage/MapPage.tsx` prehliadač stiahne `GET /api/light-points` (`services/lightPointsApi.ts`) a vykreslí zoskupené svietidlá.
2. Kliknutím na lampu sa otvorí `ReportFormPage.tsx`, ktorý načíta `GET /api/reports/submission/status` a `GET /api/reports/email-verification/status` (`services/api.ts`). Rozpracované polia sa ukladajú do `localStorage` a prílohy do IndexedDB (`utils/reportDraft/`) najviac na 30 dní.
3. Pri odoslaní `utils/buildReportFormData.ts` zostaví `multipart/form-data` a zavolá `POST /api/reports`.
4. Nginx overí voliteľnú cookie prístupu (`frontend/nginx/access.inc.template`) a prepošle `/api/reports` na `backend:5000`.
5. `backend/src/app.ts` nastaví `Cache-Control: no-store` a overí `Host === PUBLIC_ORIGIN` cez `createHostBoundary` (`middleware/productionRequestBoundary.ts`).
6. `backend/src/routes/reports.routes.ts` uplatní `createReportRateLimit` (`20` požiadaviek / `10 min` na IP) a `createReportUpload` (`middleware/reportUpload.ts`: max 5 súborov, 10 MiB na súbor, 16 MiB spolu, kontrola magic bajtov v `domain/attachmentType.ts`; obsah súborov sa drží v pamäti len vtedy, ak je nastavené `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS`).
7. `readReportDraft` (`integrations/ausemio/reportDraft.ts`) vynúti prísny zoznam povolených polí, overí `properties[vyber_sluzby]="2"`, ID lampy, UUID `submissionAttemptId`, telefón v E.164 (`utils/phone.ts`), e-mail, jazyk a typ poruchy.
8. `PostgresFaultHistoryStore.recordSubmission` (`services/faultHistory/recordSubmission.ts`) otvorí transakciu, získa `pg_advisory_xact_lock(194733, hashtext(attemptId))`, skontroluje idempotentné opakovania v `report_deliveries` a `report_submission_attempts`, zamkne lampu (`FOR UPDATE`), overí polohu lampy vnútri `backend/src/data/service-area/kosice-city.geojson` (`domain/serviceArea.ts` cez JSTS `IndexedPointInAreaLocator`), spotrebuje prípadný e-mailový OTP token v tej istej transakcii, vypočíta poznámky o opakovaných poruchách (`previousReports.ts`, `automaticNotes.ts`) a zapíše metadáta do `fault_report_history` a `report_submission_attempts`.
9. Ak je zapnuté odosielanie do AUSEMIO:
   - Pred volaním mestského endpointu `noteDeliveryStarted` zapíše záznam do `report_deliveries` cez samostatné DB spojenie, aby pád alebo timeout nespôsobil duplicitné odoslanie.
   - `ausemioSubmitter.ts` zostaví multipart požiadavku (`buildReportMultipart.ts`), odošle ju na `AUSEMIO_SUBMIT_URL` a zapíše anonymizovaný záznam do `integration_logs` (`deliveryLog.ts`).
   - Ak mesto prijme -> `report_deliveries.status = 'sent'`, odpoveď `200`.
   - Ak mesto odmietne -> transakcia sa vráti späť a `report_deliveries` sa očistí, odpoveď `502`.
   - Ak je odpoveď neistá/vyprší -> `report_deliveries.status = 'unconfirmed'`, odpoveď `202` s `retryAfterSeconds: 600`.
10. Prehliadač po `200`/`202` vymaže lokálny koncept a prejde na `/result`.

## Databázová schéma

Desať migrácií je v `backend/src/db/migrations/` (`0001`–`0010`) a ich SHA-256 kontrolné súčty sa ukladajú v `schema_migrations`. Nainštalované rozšírenia: `pgcrypto`, `postgis`, `pg_trgm`.

| Tabuľka | Účel | Kľúčové väzby a obmedzenia |
|---|---|---|
| `light_points` | Minimálna evidencia svietidiel (`id`, `inventory_number`, `geom`, časové značky) | Unikátne `inventory_number` (`COLLATE "C"`), trigram GIN index, PostGIS GIST index; `CHECK` vynucuje `canonical_inventory_number()` |
| `fault_report_history` | História porúch iba s metadátami (`submitted_at`, `service_code=2`, `fault_type_code`, `target_kind`, `light_point_id`, `target_geom`, `automatic_notes`) | Zámerne bez FK na `light_points`, aby zmazanie lampy nezničilo históriu; nikdy neukladá kontakty, opis ani fotky |
| `report_submission_attempts` | 30-dňová evidencia idempotencie (`attempt_id` UUID PK, `history_id`, `expires_at`) | `history_id` UNIQUE FK -> `fault_report_history.id` (`ON DELETE CASCADE`) |
| `report_deliveries` | Ochrana proti duplicitnému odoslaniu a kód potvrdenia (`attempt_id` PK, `code` napr. `7F3A-21`, `status` `unconfirmed\|sent`, `history_id`) | `history_id` UNIQUE FK -> `fault_report_history.id` (`ON DELETE CASCADE`) |
| `integration_logs` | Anonymizované auditné záznamy komunikácie s AUSEMIO | Iba pridávanie (`SELECT, INSERT`) pre `lighting_runtime` |
| `email_verification_challenges` | Krátkodobý stav e-mailového OTP (`intent_id` PK, 32-bajtové HMAC hashe e-mailu, OTP a tokenu) | `attempt_count` (`0..5`), `send_count` (`1..3`); nikdy neukladá surový e-mail ani kód |
| `email_verification_rate_limits` | Hodinové počítadlá limitov OTP | PK `(scope, key_digest)` pre `scope IN ('send_email','send_ip','verify_email','verify_ip')` |
| `app_settings` | Prepínače za behu (`email_verification_enabled`, `ausemio_forwarding_enabled`) | PK `key` (`TEXT`), `value` (`JSONB`) |
| `admins` | Účty administrátorov (`username`, bcrypt `password_hash`, `full_name`, `is_active`) | Účet s najnižším `id` (`min(id)`) je hlavný administrátor |
| `admin_refresh_sessions` | Rotujúce refresh relácie (`id` UUID = JWT `jti`, SHA-256 `token_hash`) | `admin_id` FK -> `admins.id` (`ON DELETE CASCADE`) |
| `admin_activity_logs` | Audit krokov administrátorov (`action`, `entity_type`, `entity_id`, `details`, snímka mena) | `admin_id` FK -> `admins.id` (`ON DELETE SET NULL`) |
| `import_batches` | Stav asynchrónneho importu svietidiel, počítadlá, lease a potvrdzovací kľúč | `uploaded_by_admin_id` -> `admins.id`; čiastočný unikátny index povoľuje najviac jeden `processing` batch |
| `import_batch_rows` | Pripravené riadky a výsledky pre každý import | `batch_id` FK -> `import_batches.id` (`ON DELETE CASCADE`); unikátne `(batch_id, source_row_number)`; `payload` sa po spracovaní vynuluje |
| `inventory_audit_events` | Audit vytvárania, úprav a mazania svietidiel | `actor_admin_id` -> `admins.id`, `import_batch_id` -> `import_batches.id` (`ON DELETE SET NULL`) |

## Neočakávané rozhodnutia a ich dôvody

- **Ukladanie iba metadát:** Kontaktné údaje, opisy ani fotografie obyvateľov sa nikdy nezapisujú do PostgreSQL ani na disk. Keď nie je nastavené `AUSEMIO_LIVE_CONFIRM`, `reportUpload.ts` overí magic bajty príloh a prichádzajúce dáta priebežne zahadzuje bez ukladania do pamäte.
- **Trojitá poistka pre AUSEMIO:** Reálne odosielanie mestu vyžaduje `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS` na serveri, zapnutie prepínača v administrácii s potvrdením `ODOSLAT` a zaškrtnutie `forwardingConsent=true` obyvateľom. `getAusemioForwardingEnabled()` sa nikdy necacheuje, takže vypnutie platí okamžite (na rozdiel od `getEmailVerificationEnabled()`, ktoré má 30 s cache).
- **Minimálna schéma svietidiel:** Migrácia `0008` odstránila stĺpce adresy, mestskej časti, typu a stavu z `light_points`, takže hlásenia používajú iba overené ID lampy a súradnice vnútri GeoJSON hranice Košíc. Nepoužíva sa žiadny geokódovací servis (ani Nominatim, ani Geoapify).
- **Predkomprimovaná cache zoznamu lámp (`lampList.ts`):** `GET /api/light-points` drží v pamäti čistý JSON aj gzip Buffer na `30 s` a zneplatňuje ich pri každej zmene alebo importe svietidiel.
- **Access JWT naviazaný na heslo:** Access token (`1 h`) obsahuje `pwd = sha256(passwordHash).slice(0, 16)`. Zmena hesla okamžite zneplatní aktívne access tokeny bez zoznamu odvolaných tokenov; refresh token (`30 d`) rotuje pri každej obnove.
- **Optimistické zamykanie:** `PUT /api/admin/street-lights/:id` porovnáva `updated_at` a pri súbežnej úprave vráti `409 LAMP_CHANGED`.
- **Oprávnenia v databáze na úrovni stĺpcov:** `database/production/grant-application-roles.sql` sa spúšťa pri každom release, najprv odoberie všetky práva, zakáže členstvo rolí, obmedzí `fault_report_history`, `inventory_audit_events`, `admin_activity_logs` a `integration_logs` pre `lighting_runtime` iba na pridávanie a na `admins` prideľuje práva po jednotlivých stĺpcoch.
