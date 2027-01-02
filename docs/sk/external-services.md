[English version](../en/external-services.md)

# Externé služby

Serverové volania externých služieb idú iba z kontajnera `backend` cez Docker sieť `egress` (SMTP a voliteľné AUSEMIO). Mapové dlaždice sťahuje priamo prehliadač návštevníka.

| Služba | Kto volá | Závislosť od poskytovateľa | Konfigurácia | Povinná? |
|---|---|---|---|---|
| Mapové dlaždice | Prehliadač návštevníka | Nezávislá od poskytovateľa (ľubovoľná URL `{z}/{x}/{y}`; predvolene OpenStreetMap) | `MAP_TILE_URL`, `MAP_TILE_URL_DARK`, `MAP_ATTRIBUTION`, `MAP_MAX_ZOOM` (pri builde) | Nie (predvolene OpenStreetMap) |
| Odchádzajúci e-mail (SMTP) | Kontajner `backend` | Nezávislá od poskytovateľa (ľubovoľný štandardný SMTP server) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Nie (potrebná iba pri zapnutom e-mailovom OTP) |
| Odchádzajúce SMS (HTTP brána) | Kontajner `backend` | `seven.io` REST API (zameniteľné v `smsVerificationProvider.ts`) | `SMS_API_KEY`, `SMS_FROM`, `SMS_API_URL` | Nie (potrebná iba pri zapnutom SMS OTP) |
| Upozornenia na výpadky služieb | Kontajner `backend` | Odosielané cez nastavený SMTP server (`serviceHealthMonitor.ts`) | `ALERT_EMAIL` | Nie (pošle e-mail pri výpadku SMS brány alebo mapových dlaždíc, max. raz za 6 h počas výpadku) |
| Mestský endpoint AUSEMIO | Kontajner `backend` | Multipart kontrakt mestského systému AUSEMIO (`backend/src/integrations/ausemio/`) | `AUSEMIO_SUBMIT_URL`, `AUSEMIO_LIVE_CONFIRM` | Nie (predvolene vypnuté) |

## Mapové dlaždice

- Sťahuje ich priamo prehliadač obyvateľa; `backend` dlaždice nikdy nevyžiadava.
- Predvolene sa používa OpenStreetMap (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, max zoom `19`).
- Mesto si môže zvoliť ľubovoľného komerčného alebo vlastného `{z}/{x}/{y}` poskytovateľa (napr. CARTO) cez `MAP_TILE_URL*` pred buildom frontend obrazu. `frontend/Dockerfile.production` automaticky doplní domény dlaždíc do Nginx `Content-Security-Policy` (`img-src`).
- Nepoužíva sa žiadna externá geokódovacia služba (ani Nominatim, ani Geoapify).

## Odchádzajúci e-mail (SMTP)

- Používa štandardné SMTP cez `nodemailer` (`backend/src/services/emailVerification/emailVerificationProvider.ts`), takže mesto môže pripojiť vlastný poštový server alebo ľubovoľného SMTP poskytovateľa bez zmeny kódu.
- Port `465` používa implicitné TLS; iný port vyžaduje STARTTLS (`requireTLS: true`), ak je nastavené `SMTP_USER`.
- Ak odoslanie cez SMTP zlyhá, nová výzva sa ihneď zmaže a obyvateľ dostane `503 EMAIL_VERIFICATION_DELIVERY_UNAVAILABLE`.

## Mestský endpoint AUSEMIO

- Cieľová adresa: `AUSEMIO_SUBMIT_URL` (predvolene `https://kosice.ausem.io/public_issues`).
- Predvolene vypnuté. Skutočné HTTP požiadavky odchádzajú **iba** pri splnení všetkých troch podmienok: `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS` na serveri, zapnuté odosielanie v administrácii (vyžaduje potvrdenie `ODOSLAT`) a `forwardingConsent=true` od obyvateľa.
- Súbežné odchádzajúce požiadavky sú obmedzené na `4` (`MAX_PARALLEL_DELIVERIES`). Pred odoslaním sa pokus zapíše do `report_deliveries` cez nezávislé DB spojenie, aby timeouty (`202` `unconfirmed`) nespôsobili duplicitné odoslanie. Anonymizované záznamy sa ukladajú do `integration_logs`.
