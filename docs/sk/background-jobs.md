[English version](../en/background-jobs.md)

# Procesy na pozadí a import dát

## Procesy na pozadí

### 1. Front hromadného importu svietidiel (`backend`)

Beží v procese `backend` (`backend/src/services/streetLightsImport/importQueueWorker.ts`) pod PostgreSQL advisory zámkom, takže importy spracováva vždy iba jedna inštancia.

- Priebežne kontroluje front, maže nepotvrdené `preview` dávky (> 15 min) a uvoľňuje zaseknuté `processing` zámky.
- Spracováva vždy jeden import v atomických 100-riadkových SQL dávkach; pri chybe obmedzenia prepne na riadok po riadku, aby platné riadky prešli.
- **Podporované formáty importu:** CSV, TSV, TXT (automaticky rozpoznané oddeľovače `;`, `,`, `\t`, `|` plus hlavička `sep=`), JSON (pole, `{ items }`, `{ data }` alebo objekt) a GeoJSON (`FeatureCollection` bodov `Point`). Dekóduje UTF-16LE/BE, striktné UTF-8 alebo Windows-1250. Súbory `.xls`/`.xlsx` odmietne.
- **Limity a pravidlá:** Max `16 MiB`, `50 000` riadkov, `500` stĺpcov, `10 000` znakov na bunku. Odbalí Excel zápis `="00123"`, odmietne vzorce (`= + - @`) a vedecký zápis a existujúce lampy nikdy nemaže. Ak stĺpce nemožno rozpoznať automaticky, `POST /api/admin/street-lights/import/preview` vráti `422 IMPORT_COLUMNS_UNKNOWN` s ukážkou 3 riadkov na ručné priradenie cez `?columns=n,lat,lon`.

### 2. Čistenie e-mailových OTP (`backend`)

`backend/src/services/emailVerification/cleanup.ts` pravidelne maže vypršané OTP výzvy (hodinu po vypršaní) a počítadlá limitov staršie než 2 dni z tabuliek `email_verification_challenges` a `email_verification_rate_limits`.

### 3. Zálohovanie databázy a zoznamu svietidiel (`backup`)

Spúšťa `database/production/backup.sh watch`:

- Každých `5 s`: Sleduje zmeny v `light_points` a exportuje snímky `lamps-<utc>.csv` (nikdy sa automaticky nemažú).
- Každých `10 min`: Vytvorí dennú zálohu `pg_dump --format=custom`, ak žiadna nevznikla za posledných `1430 min`, overí ju cez `pg_restore --list`, atomicky ju presunie a zmaže `.dump` súbory staršie než `BACKUP_DAYS` (predvolene `30`). Healthcheck kontajnera overuje prítomnosť dennej zálohy za posledných `26 h`.
