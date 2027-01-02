[Slovenská verzia](../sk/ci-cd.md)

# CI/CD and deployment

## Pipelines and triggers

### 1. CI (`.github/workflows/ci.yml`)

Triggered on every `pull_request` to `master` and every `push` to `master`. Concurrency cancels in-progress runs for pull requests on the same ref, never for `master`. Runs on `ubuntu-24.04` with Node `24.24.0`.

Five jobs run in parallel:

1. **`quality`** (10 min): Checks out full git history (`fetch-depth: 0`), installs dependencies (`npm ci` in root, backend, and frontend), runs `npm run check` (Prettier, ESLint with `--max-warnings 0`, Knip, unused CSS), and runs `scripts/quality/find-secrets.sh` (Gitleaks over full history).
2. **`frontend`** (10 min): Runs `npm ci`, `npm run typecheck`, and `npm test` (Vitest) in `frontend/`.
3. **`backend`** (10 min): Starts a PostGIS 16 service container (`lighting_test`), runs `npm ci`, `npm run typecheck:tests`, creates `pg_trgm`, runs `npm run db:migrate`, and runs `npm test` with `DATABASE_TESTS=true`.
4. **`browser`** (15 min): Starts PostGIS 16, installs Chromium via Playwright, and runs `npm --prefix frontend run test:e2e`. On failure, uploads `browser-report` (`frontend/playwright-report/` and `frontend/test-results/`, retained 7 days).
5. **`release`** (15 min): Runs `scripts/deploy/smoke-test.sh`. Builds and starts the full production Compose stack (`lighting-smoke`) from `.env.production.example`, verifies host routing, security/robots/gzip headers, `before-update` backup and restore, `lamps-*.csv` snapshots, and `access-link.sh`.

If any of these five jobs fails, the PR cannot be merged (under branch protection) and the `deploy` job does not run.

6. **`deploy`** (30 min): Runs only on `push` to `master` when `vars.DEPLOY_HOST != ''` and all five jobs above succeeded. Uses GitHub Environment `production` with concurrency group `production` (serialized, never cancelled). Connects via SSH with `StrictHostKeyChecking=yes` and passes `$GITHUB_SHA` as the remote command.

### 2. Security (`.github/workflows/security.yml`)

Triggered every Monday at `05:00 UTC` (`0 5 * * 1`), manually via `workflow_dispatch`, and on pull requests changing `**/package-lock.json`, `**/Dockerfile*`, `scripts/quality/**`, or `security.yml`. Does not block releases.

- **`packages`** (5 min, matrix `.`, `backend`, `frontend`): Runs `npm audit --audit-level=high`.
- **`images`** (20 min): Runs `scripts/quality/scan-images.sh` (builds `db`, `backend`, and `web` production images and runs Trivy for `HIGH,CRITICAL` with `--ignore-unfixed`).

### 3. Dependabot (`.github/dependabot.yml`)

Runs monthly with a 7-day cooldown, opening grouped PRs for `npm` (`packages`, `build`, `quality`), `docker` (`images`), and `github-actions` (`actions`). Ignores major upgrades of `node`, `postgis/postgis`, `express`, `react`, `react-dom`, `leaflet.markercluster`, `typescript >=6.1.0`, and odd development versions of `nginx`.

## GitHub secrets and variables

| Location | Type | Name | Purpose |
|---|---|---|---|
| Environment `production` | Secret | `DEPLOY_SSH_KEY` | Ed25519 private key for the server's restricted deploy user |
| Repository Actions | Variable | `DEPLOY_HOST` | Server hostname or IP (leave empty to skip auto-deploy) |
| Repository Actions | Variable | `DEPLOY_USER` | Restricted SSH user (created as `lighting-deploy`) |
| Repository Actions | Variable | `DEPLOY_KNOWN_HOSTS` | Verified Ed25519 host key line from `ssh-keyscan` |

## How code reaches the server

1. **One-time server setup (`scripts/deploy/prepare-server.sh <pubkey>` as root):** Clones the repo to `/srv/lighting/app`, installs `scripts/deploy/server-deploy.sh` at `/usr/local/sbin/lighting-deploy`, generates `/srv/lighting/.env` (`0600`) with random database and JWT secrets, creates the `lighting-deploy` user with `NOPASSWD` sudo for `/usr/local/sbin/lighting-deploy` only, and pins `~/.ssh/authorized_keys` to `restrict,command="sudo /usr/local/sbin/lighting-deploy \"$SSH_ORIGINAL_COMMAND\""`.
2. **Deploy execution (`/usr/local/sbin/lighting-deploy <40-hex-sha>`):**
   - Acquires an exclusive lock (`/srv/lighting/deploy.lock`, 600 s wait).
   - Fetches `origin/master` and verifies `<sha>` is an ancestor of `origin/master`.
   - Checks out detached HEAD and runs `scripts/deploy/release.sh /srv/lighting/.env`.
   - Writes `<sha>` to `/srv/lighting/released` only after `release.sh` succeeds.
3. **Inside `scripts/deploy/release.sh`:**
   1. Builds production images (`compose build`).
   2. Starts `db` and waits until healthy.
   3. If migrations already exist, creates a `before-update-<utc>-<sha12>.dump` backup.
   4. Runs `database/production/after-image-update.sql` (collation check + `ALTER EXTENSION postgis/pg_trgm UPDATE`).
   5. Runs `migrations` (`lighting_migrator`).
   6. Re-applies `database/production/grant-application-roles.sql` as `postgres`.
   7. Starts `backend` and `web` (`--wait --remove-orphans`).
   8. Starts `backup`.
   9. Prunes old images with label `org.public-lighting.application`.

Note: `server-deploy.sh` is copied to `/usr/local/sbin/lighting-deploy` during `prepare-server.sh` and does not self-update. Re-run `prepare-server.sh` after changing `server-deploy.sh` (existing `.env` and data are preserved).

## Manual deploy and rollback

### Manual deploy

On the server as root:

```sh
# Release latest origin/master
git -C /srv/lighting/app fetch origin master
lighting-deploy "$(git -C /srv/lighting/app rev-parse origin/master)"

# Apply changes to /srv/lighting/.env without changing the commit
cd /srv/lighting/app && scripts/deploy/release.sh /srv/lighting/.env
```

Pre-launch access gate script:

- `scripts/deploy/access-link.sh on | show | off` — toggles the `/vstup/<ACCESS_KEY>` cookie gate.

### Automatic rollback on failed deploy

- If `release.sh` fails after applying new migrations, its `EXIT` trap stops `backend` and restores the `before-update` dump automatically.
- `server-deploy.sh` then checks out the previous commit recorded in `/srv/lighting/released` and runs `release.sh` again.

### Manual rollback

- **Code only** (when schema is backwards-compatible):
  ```sh
  lighting-deploy <previous-40-char-commit-sha>
  ```
- **Database (and optionally code):**
  ```sh
  cd /srv/lighting/app
  scripts/deploy/restore.sh                              # list available dumps
  scripts/deploy/restore.sh <dump-file>                  # restore DB only
  scripts/deploy/restore.sh <dump-file> --with-version   # restore DB and check out matching commit
  ```
  `restore.sh` takes a `before-restore` dump first, stops `backend`, restores the chosen dump, optionally checks out the commit from the filename, and runs `release.sh`.
