# Problems and care

All commands run on the server as root, in `/srv/lighting/app`. To type less:

```sh
cd /srv/lighting/app
alias lighting='docker compose --env-file /srv/lighting/.env -f docker-compose.production.yml'
```

## The site does not work

```sh
lighting ps                            # all of db, backend, web, backup should be "healthy"
lighting logs --tail 100 backend       # or web, db, backup
df -h                                  # is the disk full?
```

| What you see | What to do |
|---|---|
| A part is stopped or unhealthy | `lighting restart backend` (or `web`, `db`) |
| Everything is healthy, the site does not open | The problem is in front: the reverse proxy, the certificate, or DNS |
| Every page answers 404 | The site is closed by a secret link. `scripts/deploy/access-link.sh show` prints it, `off` opens the site |
| It stopped after a release | [Return to the previous version](#return-to-the-previous-version) |
| The disk is full | `docker system df`; `docker builder prune` removes old build data. Then lower `BACKUP_DAYS`. Keep the files `lamps-….csv` |

## Return to the previous version

```sh
git log --oneline -10 origin/master
lighting-deploy <full id of the commit>
```

Data stay as they are. The next merge into `master` releases the newest version again, so also revert the mistake on GitHub.
If the newer version changed the structure of the database, the old one may refuse to start; use the copy made before the
release, with its version:

```sh
scripts/deploy/restore.sh                              # lists the copies
scripts/deploy/restore.sh before-update-….dump --with-version
```

## Restore the database

```sh
scripts/deploy/restore.sh                              # lists the copies
scripts/deploy/restore.sh daily-….dump
```

Everything written after the copy disappears. The present state is copied first as `before-restore-…`, so a mistake can be undone
in the same way. A copy is made every day and before every release, and kept for `BACKUP_DAYS` days.

## Restore the lamps only

A few seconds after any change of the lamps, the whole list is written to `/srv/lighting/backups` as `lamps-<time in UTC>.csv`: number,
latitude, longitude. An import makes one file, when it is finished. These files are never deleted automatically, and an emptied
list does not make a new one.

To return deleted or moved lamps, download the file from the time before the mistake and import it in the administration, with
updates allowed. Reports and accounts stay as they are. Lamps added after the copy stay too, because an import never deletes.

## A forgotten password

The first administrator changes the passwords of the others in the administration. For the first administrator:

```sh
lighting run --rm first-admin
```

## Replace a password or a key

Change it in `/srv/lighting/.env`, then run `scripts/deploy/release.sh /srv/lighting/.env`.

| Setting | Note |
|---|---|
| `JWT_SECRET` | Generate with `openssl rand -base64 32 \| tr '+/' '-_' \| tr -d '='`. Everybody signs in again |
| `SMTP_*`, `MAP_*`, `AUSEMIO_*` | Nothing else to do |
| `DB_…_PASSWORD` | Change it in the database first: `lighting exec db psql -U postgres -c '\password lighting_runtime'` (`lighting_migrator`, `lighting_bootstrap`, `postgres`) |
| Key for releases | `ssh-keygen` a new one, run `scripts/deploy/prepare-server.sh <new public key>`, replace `DEPLOY_SSH_KEY` on GitHub |

## Reports do not reach the city

The administration shows why in *Záznamy → Odoslané do AUSEMIO*. "Nepotvrdené" means that the city did not answer: look the
report up in AUSEMIO by its code. If the city refuses every report, its form has probably changed;
[reports.md](reports.md#the-request) describes what is sent. Sending can be switched off on the first page of the administration.

## Regular care

| When | What |
|---|---|
| Every week | Look at an e-mail from GitHub if the check `Security` failed. It names the package or image |
| Every month | Dependabot opens pull requests with updates. If all checks are green, merge them |
| Every month | Update the system of the server (`apt upgrade`) and restart it |
| Every half year | Try to restore a copy on another computer |
| Every year | Look at the updates that [`dependabot.yml`](../.github/dependabot.yml) leaves out; the reasons stand there |
| By December 2027 | Move to Express 5; version 4 stops getting fixes |
| By April 2028 | Move to a newer Node.js; version 24 stops getting fixes |
| By November 2028 | Move to a newer PostgreSQL; the same for version 16 |

A fix that Dependabot does not offer: `npm audit fix` in `backend` or `frontend`; for an image, the newest digest in the `FROM`
line of its `Dockerfile`.

**PostgreSQL 17 or newer** cannot read the files of version 16. Copy the database, change the image, start with an empty volume
and restore the copy. Try it on another computer first.
