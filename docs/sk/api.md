[English version](../en/api.md)

# API dokumentácia

## Autentifikácia a bezpečnostné hranice

- **Základná adresa:** Všetky endpointy sú pod `/api` s hlavičkou `Cache-Control: no-store`.
- **Kontrola hostiteľa (iba v produkcii):** Pri `NODE_ENV=production` požiadavka s nesprávnou hlavičkou `Host` vráti `403`:
  ```json
  { "success": false, "code": "request_origin_rejected", "message": "Request origin is not allowed." }
  ```
  `/api/health` prijíma `PUBLIC_HOST` aj `ADMIN_HOST`. `/api/light-points*` a `/api/reports*` prijímajú iba `PUBLIC_HOST`. `/api/admin/*` prijíma iba `ADMIN_HOST`.
- **Prihlásenie administrátora:** Cez cookies. `POST /api/admin/auth/login` nastaví cookies `access_token` (1 h) a `refresh_token` (30 d) — v produkcii s prefixom `__Host-` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure`). Chránené endpointy vracajú `401`, ak cookie chýba, vypršala alebo bolo zmenené heslo.
- **CSRF ochrana administrácie (iba v produkcii):** Každý `POST`, `PUT`, `PATCH` a `DELETE` pod `/api/admin/*` odmietne požiadavku, ak `Sec-Fetch-Site` existuje a nie je `same-origin`, a vyžaduje `Origin === ADMIN_ORIGIN` (alebo HTTPS `Referer` so zhodným originom). Inak vráti `403 request_origin_rejected`.

## Spoločné pravidlá

### Dva formáty chýb

1. **Štandardné endpointy** (všetky cesty okrem `/api/reports*`, spracované cez `backend/src/middleware/errorHandler.ts`):
   ```json
   { "success": false, "message": "Čitateľná chyba", "code": "VOLITELNY_KOD", "details": {} }
   ```
   Neexistujúca cesta: `404 { "success": false, "message": "Route not found" }`. Multer `LIMIT_FILE_SIZE` alebo priveľké telo: `413`. Neplatný JSON alebo PostgreSQL chyba nulového bajtu/kódovania (`22021`, `22P05`): `400`. Nespracované chyby `>= 500` vracajú `"Internal server error"`.
2. **Endpointy hlásení a e-mailového overenia (`/api/reports/*`):**
   ```json
   { "success": false, "error": { "code": "KOD_CHYBY", "message": "Voliteľná správa" } }
   ```
   Pole `message` sa posiela pri odoslaní `/api/reports` a pri rate limite; na `/api/reports/email-verification/*` sa vynecháva.

### Stránkovanie

Stránkované administračné endpointy prijímajú `page` (`1`..`1000000`, predvolene `1`) alebo `offset` (`0`..) a `limit` (`1`..`100`, predvolene `20` pre svietidlá, `25` pre históriu a logy).

---

## Zdravie služby

### `GET /api/health`
- **Prístup:** Verejný alebo administračný host, bez prihlásenia.
- **Účel:** Spustí `SELECT 1` na overenie pripojenia k databáze.
- **Odpoveď (`200`):** `{ "status": "ok" }`
- **Chyby:** `500` pri zlyhaní databázy.

---

## Verejné svetelné body

V produkcii vyžaduje `PUBLIC_HOST`, bez prihlásenia.

### `GET /api/light-points`
- **Účel:** Vráti všetky registrované svietidlá (30 s cache v pamäti; pri hlavičke `Accept-Encoding: gzip` vracia predkomprimovaný `gzip` s `Vary: Accept-Encoding`).
- **Odpoveď (`200`):**
  ```json
  { "success": true, "data": [{ "id": 1, "inventory_number": "DEMO-001", "latitude": "48.716385", "longitude": "21.261074" }] }
  ```

### `GET /api/light-points/:id`
- **Účel:** Vráti jedno svietidlo.
- **Odpoveď (`200`):** `{ "success": true, "data": { "id": 1, "inventory_number": "DEMO-001", "latitude": "48.716385", "longitude": "21.261074" } }`
- **Chyby:** `404` neznáme alebo neceločíselné ID.

---

## Verejné overenie e-mailu (OTP)

V produkcii vyžaduje `PUBLIC_HOST`, bez prihlásenia.

### `GET /api/reports/email-verification/status`
- **Účel:** Zistí, či je e-mailové OTP overenie zapnuté.
- **Odpoveď (`200`):** `{ "enabled": false }`
- **Chyby:** `503 EMAIL_VERIFICATION_UNAVAILABLE`.

### `POST /api/reports/email-verification/request`
- **Účel:** Odošle 6-miestny OTP kód (platnosť 10 min) cez SMTP. Prijíma iba povolené JSON kľúče.
- **Limity (1 h okno):** `3` odoslania na e-mail, `15` na IP; pauza `60 s` pred opätovným odoslaním; max `3` odoslania na jeden `intentId`.
- **Požiadavka:** `{ "email": "obyvatel@example.sk", "locale": "sk", "intentId": "<volitelne-uuidv4>" }`
- **Odpoveď (`200`):** `{ "success": true, "intentId": "<uuidv4>", "expiresInSeconds": 600, "retryAfterSeconds": 60 }`
- **Chyby:** `400 EMAIL_VERIFICATION_INVALID_REQUEST` / `EMAIL_VERIFICATION_INVALID_EMAIL`, `404 EMAIL_VERIFICATION_DISABLED` / `EMAIL_VERIFICATION_NOT_FOUND`, `410 EMAIL_VERIFICATION_EXPIRED`, `429 EMAIL_VERIFICATION_RATE_LIMITED` (`Retry-After`) / `EMAIL_VERIFICATION_RESEND_COOLDOWN` (`Retry-After`) / `EMAIL_VERIFICATION_SEND_LIMIT`, `503 EMAIL_VERIFICATION_DELIVERY_UNAVAILABLE` / `EMAIL_VERIFICATION_UNAVAILABLE`.

### `POST /api/reports/email-verification/verify`
- **Účel:** Overí 6-miestny OTP kód a vráti jednorazový token. Prijíma iba povolené JSON kľúče.
- **Limity (1 h okno):** `15` pokusov na e-mail, `30` na IP; max `5` pokusov na výzvu.
- **Požiadavka:** `{ "intentId": "<uuidv4>", "email": "obyvatel@example.sk", "code": "123456" }`
- **Odpoveď (`200`):** `{ "success": true, "verificationToken": "<43-znakovy-base64url>", "expiresInSeconds": 540 }`
- **Chyby:** `400 EMAIL_VERIFICATION_INVALID_REQUEST` / `EMAIL_VERIFICATION_INVALID_EMAIL` / `EMAIL_VERIFICATION_INVALID_CODE`, `404 EMAIL_VERIFICATION_DISABLED` / `EMAIL_VERIFICATION_NOT_FOUND`, `409 EMAIL_VERIFICATION_ALREADY_USED`, `410 EMAIL_VERIFICATION_EXPIRED`, `429 EMAIL_VERIFICATION_RATE_LIMITED` (`Retry-After`) / `EMAIL_VERIFICATION_ATTEMPTS_EXHAUSTED`, `503 EMAIL_VERIFICATION_UNAVAILABLE`.

---

## Verejné hlásenia porúch

V produkcii vyžaduje `PUBLIC_HOST`, bez prihlásenia.

### `GET /api/reports/phone-verification/status`, `POST /api/reports/phone-verification/request`, `POST /api/reports/phone-verification/verify`
- **Účel:** Rovnaký životný cyklus 6-miestneho OTP ako pri e-maile, doručovaný cez SMS (`phone` normalizované do medzinárodného formátu E.164). Používa doménovo oddelené HMAC odtlačky v rovnakých tabuľkách.
- **Požiadavka (`request`):** `{ "phone": "+421901234567", "locale": "sk", "intentId": "<volitelne-uuidv4>" }`
- **Požiadavka (`verify`):** `{ "intentId": "<uuidv4>", "phone": "+421901234567", "code": "123456" }`
- **Chyby:** `PHONE_VERIFICATION_*` ekvivalenty chýb e-mailového overenia.

### `GET /api/reports/submission/status`
- **Účel:** Vráti, či je zapnuté reálne odosielanie do AUSEMIO.
- **Odpoveď (`200`):** `{ "forwarding": false }`

### `POST /api/reports`
- **Účel:** Overí a uloží metadáta hlásenia poruchy a voliteľne ho prepošle do AUSEMIO. Limit: `20` požiadaviek / `10 min` na IP (`429 REPORT_RATE_LIMITED`).
- **Požiadavka:** `multipart/form-data` (prísny zoznam povolených polí; neznáme alebo duplicitné textové polia vracajú `400 REPORT_INVALID`; max 5 súborov v `files[]`, 10 MiB/súbor, 16 MiB spolu; povolené typy podľa magic bajtov: JPEG, PNG, GIF, WebP, HEIC/HEIF, AVIF, PDF).

| Pole | Povinné | Poznámky |
|---|---|---|
| `properties[vyber_sluzby]` | Áno | Musí mať hodnotu `"2"` |
| `lightPointId` | Áno | Kladné celé číslo ID lampy vnútri hranice Košíc |
| `submissionAttemptId` | Áno | UUID pre 30-dňovú idempotenciu |
| `properties[tel_cislo]` | Áno | Prevedené do E.164 (10-ciferné `0...` sa berie ako `+421`) |
| `email` | Áno | Platný e-mail (<= 254 znakov) |
| `locale` | Áno | `sk` alebo `en` |
| `properties[typ_poruchy]` | Povinné v UI (voliteľné v API) | Jedno z `Q`, `Q1`, `Q2`, `Q3`, `Q4`, `Q6`, `Q10`, `Q61`, `Q99` |
| `properties[iny_druh_poruchy]` | Iba pri `typ_poruchy=Q99` | <= 2 000 znakov; pri iných typoch zakázané |
| `properties[detail_decription]` | Nie | <= 2 000 znakov (presný AUSEMIO názov `decription`) |
| `forwardingConsent` | Ak je zapnuté odosielanie | Musí mať hodnotu `"true"` |
| `emailVerificationIntentId`, `emailVerificationToken` | Ak je zapnuté e-mailové OTP | Z `/api/reports/email-verification/*` |
| `phoneVerificationIntentId`, `phoneVerificationToken` | Ak je zapnuté SMS OTP | Z `/api/reports/phone-verification/*` |
| `files[]` | Nie | 0–5 príloh |

- **Odpoveď (`200` potvrdené/lokálne, alebo `202` nepotvrdené doručenie do AUSEMIO):**
  ```json
  { "success": true, "duplicate": false, "forwarded": false, "filesReceived": 1, "receiptId": "7F3A-21" }
  ```
  Pri `202` obsahuje navyše `"unconfirmed": true, "retryAfterSeconds": 600`.
- **Chyby:** `400 REPORT_INVALID`, `400 REPORT_FILE_TYPE`, `400/404/422 REPORT_INVALID_LAMP`, `403 EMAIL_VERIFICATION_REQUIRED`, `409 REPORT_FORWARDING_CONSENT_REQUIRED`, `413 REPORT_TOO_LARGE`, `429 REPORT_RATE_LIMITED`, `502 REPORT_FORWARDING_FAILED` (mesto odmietlo alebo `>= 4` súbežné odoslania), `503 REPORT_UNAVAILABLE`.

---

## Prihlásenie administrátora

V produkcii vyžaduje `ADMIN_HOST`. Zapisovacie endpointy vyžadujú CSRF hlavičky.

| Metóda a cesta | Účel | Požiadavka | Odpoveď | Chyby |
|---|---|---|---|---|
| `POST /api/admin/auth/login` | Prihlásenie a nastavenie cookies. Limit (iba neúspešné, 15 min): `20` na IP+meno, `100` na IP | `{ username, password }` | `200 { success: true, data: { id, username, fullName, isMain } }` | `400`, `401`, `429` |
| `POST /api/admin/auth/refresh` | Rotácia refresh relácie a vydanie nových cookies | Refresh cookie | `200 { success: true, data: <AdminUser> }` | `401` |
| `POST /api/admin/auth/logout` | Zrušenie refresh relácie a vymazanie cookies | Refresh cookie (voliteľne) | `200 { success: true, message: "Logged out" }` | — |
| `GET /api/admin/auth/me` | Vráti prihláseného admina alebo `null` | Session cookies | `200 { success: true, data: <AdminUser \| null> }` | `401`, ak access vypršal a refresh cookie existuje |

---

## Účty administrátorov

Vyžaduje `ADMIN_HOST` a prihlásenie.

| Metóda a cesta | Prístup | Telo požiadavky | Odpoveď | Chyby |
|---|---|---|---|---|
| `POST /api/admin/accounts` | Ľubovoľný admin | `{ username (3–80 [A-Za-z0-9._-]), password (12+ znakov, <=72 bajtov), fullName? (1–200) }` | `201 { success: true, data: { id, username } }` | `400`, `409` |
| `GET /api/admin/accounts` | Hlavný admin (`isMain`) | — | `200 { success: true, data: [{ id, username, fullName, createdAt, isMain }] }` | `403` |
| `PUT /api/admin/accounts/:id/password` | Hlavný admin | `{ password }` (zneplatní všetky relácie aj access tokeny) | `200 { success: true, data: null }` | `400`, `403`, `404` |
| `DELETE /api/admin/accounts/:id` | Hlavný admin | — (hlavného admina nemožno zmazať) | `200 { success: true, data: null }` | `403`, `404`, `409` |

---

## Svietidlá a import/export (administrácia)

Vyžaduje `ADMIN_HOST` a prihlásenie.

| Metóda a cesta | Účel | Parametre / Telo | Odpoveď | Chyby |
|---|---|---|---|---|
| `GET /api/admin/street-lights` | Stránkovaný zoznam lámp s počtami hlásení | Query: `page`, `limit` (<=100, predvolene 20), `search` (<=100 znakov), `sortBy` (`id\|inventory_number\|created_at\|updated_at\|report_count\|last_report`), `sortOrder` (`asc\|desc`), `period` (`all\|24h\|7d\|30d\|90d`), `reportedOnly=true` | `200 { success: true, data: { items, pagination } }` | `400` |
| `GET /api/admin/street-lights/export` | Streamovaný export (`street-lights-YYYY-MM-DD.<fmt>`) | Query: `format` (`csv` predvolene, `json`, `geojson`), `search` | `200` stream súboru | `400` |
| `GET /api/admin/street-lights/:id` | Detail jednej lampy | Parameter: `id` | `200 { success: true, data: <Lamp> }` | `400`, `404` |
| `POST /api/admin/street-lights` | Vytvorenie lampy | `{ inventory_number (alebo inventoryNumber), latitude, longitude, allow_outside? }` | `201 { success: true, data: <Lamp> }` | `400`, `409`, `422 LAMP_OUTSIDE_CITY` |
| `PUT /api/admin/street-lights/:id` | Úprava lampy (optimistický zámok cez `updated_at`) | Čiastočne `{ inventory_number, latitude, longitude, updated_at?, allow_outside? }` | `200 { success: true, data: <Lamp> }` | `400`, `404`, `409` (`LAMP_CHANGED` alebo duplicita), `422 LAMP_OUTSIDE_CITY` |
| `DELETE /api/admin/street-lights/:id` | Zmazanie lampy | Parameter: `id` | `200 { success: true, message: "Svetelný bod bol odstránený" }` | `400`, `404` |
| `POST /api/admin/street-lights/import/preview` | Nahratie súboru a 15-min náhľad importu | Multipart `file` (<=16 MiB CSV/TSV/TXT/JSON/GeoJSON); Query: `columns=n,lat,lon`, `page`, `limit` | `200 { success: true, data: <ImportPreview> }` | `400`, `413`, `422 IMPORT_COLUMNS_UNKNOWN` |
| `GET /api/admin/street-lights/import/preview/:previewId` | Stránkovanie a triedenie náhľadu (iba vlastník náhľadu) | Query: `page`, `limit`, `sortBy` (`rowIndex\|inventoryNumber\|action\|message`), `sortOrder` | `200 { success: true, data: <ImportPreview> }` | `400`, `404` |
| `POST /api/admin/street-lights/import/confirm` | Zaradenie náhľadu do frontu (idempotentné) | `{ previewId, allowUpdate }` | `202 { success: true, data: { batchId, status, totalRows } }` | `400` |
| `GET /api/admin/street-lights/imports/:id` | Stav a počítadlá importu | Parameter: `id` | `200 { success: true, data: <ImportBatch> }` | `400`, `404` |
| `GET /api/admin/street-lights/imports/:id/rows` | Riadky importu podľa výsledku | Query: `outcome`, `limit` (predvolene 50, <=100), `cursor`, `page` | `200 { success: true, data: { items, nextCursor } }` | `400`, `404` |

---

## História porúch, logy a nastavenia (administrácia)

Vyžaduje `ADMIN_HOST` a prihlásenie.

| Metóda a cesta | Účel | Parametre / Telo | Odpoveď | Chyby |
|---|---|---|---|---|
| `GET /api/admin/reports/overview` | Počet lámp, počty hlásení za 24h/7d/30d, posledných 8 hlásení so stavom a kódom doručenia | — | `200 { success: true, data: { inventoryTotal, reports24h, reports7d, reports30d, recent } }` | — |
| `GET /api/admin/reports/history` | Stránkovaná história porúch (iba metadáta) | Query: `limit` (1–100, predvolene 25), `page` alebo `offset` | `200 { success: true, data: { items, total, pagination } }` | `400` |
| `GET /api/admin/logs/activity` | Log aktivít administrátorov | Query: `limit` (1–100, predvolene 25), `page` alebo `offset` | `200 { success: true, data: { items, total, limit, offset } }` | `400` |
| `GET /api/admin/logs/inventory` | Auditný log ručných úprav svietidiel (`import_batch_id IS NULL`) | Rovnaké | `200 { success: true, data: { items, total, limit, offset } }` | `400` |
| `GET /api/admin/logs/imports` | História hromadných importov | Rovnaké | `200 { success: true, data: { items, total, limit, offset, page, totalPages } }` | `400` |
| `GET /api/admin/logs/integration` | Posledných 100 anonymizovaných záznamov AUSEMIO (bez stránkovania) | — | `200 { success: true, data: [{ id, reference_code, integration_type, status, error_message, created_at }] }` | — |
| `GET /api/admin/settings/contact-verification` | Spoločný stav e-mailového a SMS OTP vrátane živej kontroly SMTP a SMS brány | — | `200 { success: true, data: { email, phone } }` | — |
| `GET /api/admin/settings/email-verification` | Stav e-mailového OTP a dostupnosti SMTP | — | `200 { success: true, data: { enabled, mailConfigured } }` | — |
| `PUT /api/admin/settings/email-verification` | Prepnutie e-mailového OTP | Presné telo `{ enabled: boolean }` | `200 { success: true, data: { enabled, mailConfigured } }` | `400`, `409` ak `!mailConfigured` |
| `GET /api/admin/settings/phone-verification` | Stav SMS OTP a dostupnosti SMS brány | — | `200 { success: true, data: { enabled, smsConfigured } }` | — |
| `PUT /api/admin/settings/phone-verification` | Prepnutie SMS OTP | Presné telo `{ enabled: boolean }` | `200 { success: true, data: { enabled, smsConfigured } }` | `400`, `409` ak `!smsConfigured` |
| `GET /api/admin/settings/ausemio-forwarding` | Stav odosielania do AUSEMIO, povolenie servera a cieľová URL | — | `200 { success: true, data: { enabled, allowed, target } }` | — |
| `PUT /api/admin/settings/ausemio-forwarding` | Prepnutie reálneho odosielania do AUSEMIO | `{ enabled: boolean, confirmation?: "ODOSLAT" }` (`confirmation` povinné pri zapnutí) | `200 { success: true, data: { enabled, allowed, target } }` | `400`, `409` ak `!allowed` |
