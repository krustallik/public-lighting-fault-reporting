# API

Everything is under `/api`. The answer is `{"success": true, "data": …}` or `{"success": false, "message": …, "code"?}`. The
addresses under `/reports` put their fields next to `success` and an error into `error: {code, message?}`.

On a server the public addresses answer only on the public host and `/admin` only on the host of the administration; otherwise 403
`request_origin_rejected`.

## Public

| Address | Parameters | Answer |
|---|---|---|
| `GET /health` | | 200 when the server and the database work; on both hosts |
| `GET /light-points` | `bbox=west,south,east,north`, optional | Lamps: `id`, `inventory_number`, `latitude`, `longitude` |
| `GET /light-points/:id` | | One lamp, or 404 |
| `GET /reports/submission/status` | | `forwarding`: are reports sent to the city |
| `GET /reports/email-verification/status` | | `enabled` |
| `POST /reports/email-verification/request` | `email`, `locale` (`sk`, `en`), `intentId` when sending again | `intentId`, `expiresInSeconds`, `retryAfterSeconds` |
| `POST /reports/email-verification/verify` | `intentId`, `email`, `code` | `verificationToken`, `expiresInSeconds` |
| `POST /reports` | a form, below | `receiptId`, `duplicate`, `forwarded`; with 202 also `unconfirmed`, `retryAfterSeconds` |

### Fields of a report (`multipart/form-data`)

| Field | Required | Value |
|---|---|---|
| `properties[vyber_sluzby]` | yes | `2` |
| `lightPointId` | yes | id of the lamp |
| `properties[typ_poruchy]` | yes | [code of the fault](reports.md#the-request) |
| `properties[iny_druh_poruchy]` | no | only with `Q99` |
| `properties[detail_decription]` | no | description |
| `properties[tel_cislo]` | yes | `+421901234567` |
| `email`, `locale` | yes | `sk` or `en` |
| `submissionAttemptId` | yes | UUID, the same when the report is repeated |
| `forwardingConsent` | when sending is on | `true` |
| `emailVerificationIntentId`, `emailVerificationToken` | when codes are on | from `verify` |
| `files[]` | no | 5 files, 10 MiB each, 16 MiB together |

| Status | Code | Meaning |
|---|---|---|
| 200 | | Stored, or recognised as a repeat (`duplicate: true`) |
| 202 | | Sent, but the city did not confirm it. May be repeated after `retryAfterSeconds` |
| 400 | `REPORT_INVALID`, `REPORT_INVALID_LAMP` | Wrong or unknown field |
| 403 | `EMAIL_VERIFICATION_REQUIRED` | |
| 404, 422 | `REPORT_INVALID_LAMP` | The lamp does not exist, or is outside the city |
| 409 | `REPORT_FORWARDING_CONSENT_REQUIRED` | |
| 413 | `REPORT_TOO_LARGE` | |
| 429 | `REPORT_RATE_LIMITED` | See the header `Retry-After` |
| 502 | `REPORT_FORWARDING_FAILED` | The city refused it or could not be reached; may be repeated at once |
| 503 | `REPORT_UNAVAILABLE` | Try later |

The codes of e-mail verification all begin with `EMAIL_VERIFICATION_`; they are in `routes/emailVerification.routes.ts`.

## Administration

Everything except the first four needs a session (401). Requests that change something must come from the site of the
administration (403).

| Address | Parameters | Notes |
|---|---|---|
| `POST /admin/auth/login` | `username`, `password` | Sets the cookies; 429 after 20 attempts in 15 minutes |
| `POST /admin/auth/refresh` | cookie | Renews the session |
| `POST /admin/auth/logout` | cookie | |
| `GET /admin/auth/me` | cookie | The administrator or `null`; 401 when the session should be renewed |
| `GET /admin/accounts` | | First administrator only |
| `POST /admin/accounts` | `username`, `password`, `fullName` | 201, or 409 when the name is taken |
| `PUT /admin/accounts/:id/password` | `password` | First administrator only |
| `DELETE /admin/accounts/:id` | | First administrator only |
| `GET /admin/street-lights` | `page`, `limit`, `search`, `sortBy`, `sortOrder`, `period`, `reportedOnly` | List with counts of reports |
| `POST /admin/street-lights` | `inventory_number`, `latitude`, `longitude` | 201, or 409 when the number is taken |
| `GET`, `PUT`, `DELETE /admin/street-lights/:id` | as above | |
| `GET /admin/street-lights/export` | `format` = `csv`, `json`, `geojson`; `search` | A file |
| `POST /admin/street-lights/import/preview` | `file`; `columns=number,latitude,longitude` | 422 `IMPORT_COLUMNS_UNKNOWN` with the columns to choose from |
| `GET /admin/street-lights/import/preview/:previewId` | `page`, `limit`, `sortBy`, `sortOrder` | |
| `POST /admin/street-lights/import/confirm` | `previewId`, `allowUpdate` | 202 with `batchId` |
| `GET /admin/street-lights/imports/:id` | | State and counts |
| `GET /admin/street-lights/imports/:id/rows` | `outcome`, `limit`, `cursor`, `page` | Results of rows |
| `GET /admin/reports/overview`, `/history` | history: `page`, `limit` | |
| `GET /admin/logs/activity`, `/inventory`, `/imports`, `/integration` | `page`, `limit` | `integration`: the last 100 deliveries to the city |
| `GET`, `PUT /admin/settings/email-verification` | `enabled` | 409 when no mail server is set |
| `GET`, `PUT /admin/settings/ausemio-forwarding` | `enabled`, `confirmation: "ODOSLAT"` to switch on | 409 when the server does not allow it |
