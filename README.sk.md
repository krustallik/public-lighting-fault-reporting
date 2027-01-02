[English version](README.md)

# Nahlasovanie porúch verejného osvetlenia (Košice)

Webová aplikácia pre obyvateľov Košíc na výber registrovaného svietidla na mape a odoslanie hlásenia poruchy verejného osvetlenia po slovensky alebo po anglicky. Hlásenia sa ukladajú iba ako metadáta (kontakty, opisy ani fotografie obyvateľov sa neukladajú), s voliteľným odosielaním do mestského systému AUSEMIO a voliteľným overením e-mailu cez OTP kód. Administrátori spravujú zoznam svietidiel (CRUD aj hromadný import/export), prezerajú históriu porúch a auditné logy a prepínajú funkcie v samostatnej administrácii.

## Požiadavky

- Docker a Docker Compose (na spustenie celého projektu lokálne a na databázové testy)
- Node.js `24.24.0` (presná verzia z Dockerfile a CI) a npm (na kontrolu kódu, testy alebo spustenie mimo Dockera)
- PostgreSQL `16` s rozšíreniami PostGIS `3.6` (alebo `3.7`), `pgcrypto` a `pg_trgm`, ak spúšťate backend priamo bez Dockera
- Python 3 (iba pri opätovnom generovaní hranice územia Košíc cez `npm --prefix backend run generate:service-area`)

## Lokálne spustenie

### Cez Docker Compose

1. Naklonujte repozitár a prejdite do priečinka:
   ```sh
   git clone https://github.com/krustallik/public-lighting-fault-reporting.git
   cd public-lighting-fault-reporting
   ```
2. Spustite PostgreSQL, databázové migrácie, backend a oba frontendy:
   ```sh
   docker compose up -d --build
   ```
3. Voliteľne naplňte prázdnu databázu 48 ukážkovými lampami (`DEMO-001`..`DEMO-048`) a účtom `admin` (vygenerované heslo sa vypíše raz do terminálu):
   ```sh
   docker compose run --rm seed
   ```
4. Otvorte aplikácie v prehliadači:
   - Verejná mapa: `http://localhost:5173`
   - Administrácia: `http://localhost:5174`
   - Backend API: `http://localhost:5000/api/health`
   - PostgreSQL: `127.0.0.1:5432` (databáza `lighting_faults_dev`, používateľ `postgres`, heslo `postgres`)

Zastavenie a odstránenie kontajnerov:

```sh
docker compose down
```

### Bez Dockera (v Dockeri beží len databáza)

1. Spustite iba PostgreSQL:
   ```sh
   docker compose up -d db
   ```
2. Nainštalujte závislosti v koreňovom priečinku, backende a frontende:
   ```sh
   npm ci
   npm ci --prefix backend
   npm ci --prefix frontend
   ```
3. Spustite databázové migrácie:
   ```sh
   DB_HOST=127.0.0.1 DB_PORT=5432 DB_NAME=lighting_faults_dev DB_USER=postgres DB_PASSWORD=postgres npm --prefix backend run db:migrate
   ```
4. Spustite backend a oba frontendy v samostatných termináloch:
   ```sh
   DB_HOST=127.0.0.1 DB_PORT=5432 DB_NAME=lighting_faults_dev DB_USER=postgres DB_PASSWORD=postgres npm --prefix backend run dev
   npm --prefix frontend run dev
   npm --prefix frontend run dev:admin
   ```
5. Otvorte `http://localhost:5173` (verejná stránka) a `http://localhost:5174` (administrácia). Oba Vite dev servery štandardne presmerujú `/api` na `http://127.0.0.1:5000`.

## Premenné prostredia

Pre lokálne úpravy portov alebo mapy použite `.env.example`, pre produkciu `.env.production.example`. Pri tajných premenných označených `(alebo _FILE)` môžete namiesto priamej hodnoty zadať `<NAZOV>_FILE` s cestou k súboru, ale nie oboje naraz.

### Lokálny vývoj (`docker-compose.yml` a `.env.example`)

| Premenná | Účel | Povinná | Príklad |
|---|---|---|---|
| `FRONTEND_PORT` | Localhost port verejného Vite servera | Nie | `5173` |
| `ADMIN_FRONTEND_PORT` | Localhost port administračného Vite servera | Nie | `5174` |
| `BACKEND_PORT` | Localhost port Express API | Nie | `5000` |
| `DB_PORT` | Localhost port pre PostgreSQL | Nie | `5432` |
| `VITE_DEV_PROXY_TARGET` | Cieľ backendu pre Vite proxy na `/api` | Nie | `http://127.0.0.1:5000` |
| `CHOKIDAR_USEPOLLING` | Zapne 1 s polling súborov v Dockeri na Windows/macOS | Nie | `true` |
| `MAP_TILE_URL` | Šablóna URL dlaždíc svetlej mapy (`{z}/{x}/{y}`); predvolene OpenStreetMap | Nie | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` |
| `MAP_TILE_URL_DARK` | Voliteľná šablóna URL dlaždíc tmavej mapy | Nie | `https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png` |
| `MAP_ATTRIBUTION` | HTML text autorstva zobrazený na mape | Nie | `&copy; OpenStreetMap contributors` |
| `MAP_MAX_ZOOM` | Maximálne priblíženie mapy (predvolene `19`) | Nie | `18` |

### Runtime backendu a produkcia (`docker-compose.production.yml` a `.env.production.example`)

| Premenná | Účel | Povinná | Príklad |
|---|---|---|---|
| `NODE_ENV` | Režim behu; `production` zapína prísne kontroly, kontrolu `Host`, CSRF ochranu a `__Host-` cookies | V produkcii | `production` |
| `PORT` | HTTP port Express servera (predvolene `5000`) | Nie | `5000` |
| `COMPOSE_PROJECT_NAME` | Prefix Compose stacku a obrazov (predvolene `lighting`) | Nie | `lighting` |
| `PUBLIC_HOST` | Doména verejnej stránky (vytvára `PUBLIC_ORIGIN=https://<PUBLIC_HOST>`) | V produkcii | `mapa.example.sk` |
| `ADMIN_HOST` | Doména administrácie (musí sa líšiť od `PUBLIC_HOST`) | V produkcii | `mapa-admin.example.sk` |
| `PROXY_NETWORK` | Externá Docker sieť zdieľaná s reverse proxy na serveri | V produkcii | `proxy` |
| `INTERNAL_SUBNET` | CIDR podsiete internej Docker siete | Nie | `172.30.0.0/24` |
| `WEB_IP` | Pevná IPv4 adresa kontajnera `web` v sieti `internal`; zodpovedá `TRUST_PROXY_CIDRS` | Nie | `172.30.0.250` |
| `TRUST_PROXY_CIDRS` | Dôveryhodné CIDR reverse proxy (v produkcii presne jedna IPv4 `/32`) | V produkcii | `172.30.0.250/32` |
| `DB_HOST` | Adresa PostgreSQL servera (predvolene `localhost`) | V produkcii | `db` |
| `DB_NAME` | Názov databázy (predvolene `lighting_faults`) | V produkcii | `lighting` |
| `DB_USER` | Databázová rola pre runtime (v produkcii musí byť `lighting_runtime`) | V produkcii | `lighting_runtime` |
| `DB_PASSWORD` (alebo `_FILE`) | Heslo runtime roly (v Compose `DB_RUNTIME_PASSWORD`) | V produkcii | `<32-byte-base64url>` |
| `DB_ADMIN_PASSWORD` | Heslo superpoužívateľa `postgres` pre kontajnery `db` a `backup` | V produkcii | `<32-byte-base64url>` |
| `DB_MIGRATOR_PASSWORD` | Heslo roly `lighting_migrator` pre kontajner `migrations` | V produkcii | `<32-byte-base64url>` |
| `DB_BOOTSTRAP_PASSWORD` | Heslo roly `lighting_bootstrap` pre kontajner `first-admin` | V produkcii | `<32-byte-base64url>` |
| `JWT_SECRET` (alebo `_FILE`) | Base64url tajomstvo bez `=` (>= 32 bajtov) na JWT a HMAC hashe pre e-mailové OTP | V produkcii alebo pri OTP | `<32-byte-base64url>` |
| `ACCESS_KEY` | Voliteľný kľúč na uzamknutie webu pred spustením cez `/vstup/<ACCESS_KEY>` | Nie | `<nahodny-kluc>` |
| `EMAIL_VERIFICATION_ENABLED` | Počiatočná hodnota (`true`/`false`) e-mailového OTP pred prepnutím v administrácii | Nie | `false` |
| `SMTP_HOST` | SMTP server pre e-mailové OTP kódy; bez neho nemožno OTP v administrácii zapnúť | Ak je OTP zapnuté | `smtp.example.sk` |
| `SMTP_PORT` | SMTP port (predvolene `587`; `465` používa implicitné TLS, ostatné vyžadujú STARTTLS pri prihlásení) | Nie | `465` |
| `SMTP_USER` | Prihlasovacie meno k SMTP (nechajte prázdne pre relay bez autentifikácie) | Nie | `otp@example.sk` |
| `SMTP_PASSWORD` (alebo `_FILE`) | Heslo k SMTP | Ak je `SMTP_USER` | `<smtp-heslo>` |
| `MAIL_FROM` | Adresa odosielateľa (<= 254 znakov) | Ak je `SMTP_HOST` | `otp@example.sk` |
| `PHONE_VERIFICATION_ENABLED` | Počiatočná hodnota (`true`/`false`) SMS OTP pred prepnutím v administrácii | Nie | `false` |
| `SMS_API_KEY` (alebo `_FILE`) | API kľúč pre SMS bránu (`seven.io`) na odosielanie SMS OTP kódov | Ak je SMS OTP zapnuté | `<sms-api-kluc>` |
| `SMS_FROM` | Alfanumerický odosielateľ SMS (max. 11 GSM-7 znakov) | Nie | `Kosice` |
| `SMS_API_URL` | URL adresa SMS brány | Nie | `https://gateway.seven.io/api/sms` |
| `ALERT_EMAIL` | E-mailová adresa pre automatické upozornenia pri výpadku externej služby (SMS brána, mapové dlaždice); vyžaduje `SMTP_*` | Nie | `ops@example.sk` |
| `AUSEMIO_SUBMIT_URL` | Mestský endpoint na hlásenia (`https://...`; predvolene `https://kosice.ausem.io/public_issues`) | Nie | `https://kosice.ausem.io/public_issues` |
| `AUSEMIO_LIVE_CONFIRM` | Musí mať presnú hodnotu `SEND_REAL_REPORTS`, aby sa dalo v administrácii zapnúť reálne odosielanie do AUSEMIO | Nie | `SEND_REAL_REPORTS` |
| `BACKUP_DIR` | Priečinok na hostiteľovi pripojený ako `/backups` v kontajneri `backup` | Nie | `/srv/lighting/backups` |
| `BACKUP_DAYS` | Počet dní uchovávania `.dump` záloh (`lamps-*.csv` sa nikdy nemažú) | Nie | `30` |

V produkcii sa HTTP backend nespustí, ak je v jeho prostredí prítomná akákoľvek premenná `MIGRATION_DB_*`, `BOOTSTRAP_DB_*` alebo `DB_ADMIN_*`. Jednorazové kontajnery `migrations` a `first-admin` používajú vlastné premenné `MIGRATION_DB_*` a `BOOTSTRAP_DB_*`.

## Testy, linter a build

Spúšťajte z koreňového priečinka repozitára:

```sh
# Kontrola formátovania, ESLint (--max-warnings 0), Knip a nepoužívané CSS
npm run check

# Automatické formátovanie cez Prettier
npm run format

# Typecheck, unit testy, kontrola územia a build backendu
npm --prefix backend run typecheck:tests
npm --prefix backend test
npm --prefix backend run check:service-area
npm --prefix backend run build

# Typecheck, unit testy a produkčný build frontendu
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
```

PostgreSQL integračné testy v `backend/tests/integration/*.postgres.test.ts` sa preskočia, kým nie je nastavené `DATABASE_TESTS=true`, `DB_HOST=127.0.0.1` a `DB_NAME` končiace na `_test`.

End-to-end testy v prehliadači vyžadujú PostgreSQL s `pg_trgm` a Chromium (`npx --prefix frontend playwright install chromium`):

```sh
npm --prefix frontend run test:e2e
```

## Hlavné priečinky

- `backend/` — Express API, kontrola územia Košíc, AUSEMIO klient, e-mailové OTP, PostgreSQL migrácie, import worker a testy
- `frontend/apps/public/` — verejná React SPA (mapa, formulár s ukladaním rozpracovaného hlásenia, e-mailové OTP, potvrdenie, statické návody SK/EN)
- `frontend/apps/admin/` — samostatná React SPA pre administrátorov (prehľad, svietidlá, import/export, história porúch, auditné logy, účty, prepínače)
- `frontend/shared/` — zdieľané základné štýly a API pomocníci
- `frontend/nginx/` — produkčné Nginx šablóny, bezpečnostné hlavičky, CSP a voliteľné zamknutie webu
- `database/` — vývojový init SQL a produkčný PostGIS Dockerfile, skripty na roly, minimálne oprávnenia a zálohovanie
- `scripts/deploy/` — príprava servera, release, rollback, obnova databázy, prístupový odkaz a produkčný smoke test
- `scripts/quality/` — kontrola nepoužívaného CSS, skenovanie tajomstiev (Gitleaks) a Docker obrazov (Trivy)
- `docs/` — technická dokumentácia (`docs/en/`, `docs/sk/`) a ukážky obrazoviek

## Dokumentácia

- [Architektúra](docs/sk/architecture.md) — časti systému, tok požiadavky, databázová schéma a kľúčové rozhodnutia
- [API dokumentácia](docs/sk/api.md) — autentifikácia, formáty chýb, limity a všetky endpointy
- [CI/CD a deploy](docs/sk/ci-cd.md) — GitHub Actions pipelines, potrebné secrets, nasadenie na server a rollback
- [Procesy na pozadí a import dát](docs/sk/background-jobs.md) — front importu svietidiel, čistenie OTP a zálohy
- [Externé služby](docs/sk/external-services.md) — mapové dlaždice, SMTP a voliteľné odosielanie do AUSEMIO (nezávislosť od poskytovateľa)
