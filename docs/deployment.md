# New server

Everything runs on one Linux server with Docker Compose: the database, the backend, one Nginx for both sites, and daily copies
of the database. In front of them stands a reverse proxy that takes care of HTTPS.

You need: a Linux server with 2 GB of memory or more, Git, Docker with Compose, and two host names that point to the server, one for
the map and one for the administration.

## 1. Prepare the server

Fork the repository on GitHub. On the server, as root:

```sh
git clone https://github.com/<you>/public-lighting-fault-reporting.git /root/lighting-setup
ssh-keygen -t ed25519 -N "" -f /root/lighting-deploy-key
cd /root/lighting-setup
REPOSITORY=https://github.com/<you>/public-lighting-fault-reporting.git \
  scripts/deploy/prepare-server.sh /root/lighting-deploy-key.pub
```

The script clones the application to `/srv/lighting/app`, writes `/srv/lighting/.env` with generated passwords, and creates the
user `lighting-deploy`. The key made above can do a single thing on the server: release a commit of `master`.

## 2. Settings

Fill in `PUBLIC_HOST`, `ADMIN_HOST` and `PROXY_NETWORK` in `/srv/lighting/.env`. The rest can stay as it is; each line is
explained in [`.env.production.example`](../.env.production.example). Keep a copy of this file in a safe place.

## 3. Reverse proxy

Skip this if the server already has one: connect it to the network from `PROXY_NETWORK` and send both hosts to
`lighting-web:8080`. It must pass the visitor's address in `X-Forwarded-For`, because the limits of attempts count by it.

Otherwise Caddy is enough. It gets the HTTPS certificates by itself. `/srv/caddy/Caddyfile`:

```
mapa.example.sk, mapa-admin.example.sk {
	encode zstd gzip
	reverse_proxy lighting-web:8080
}
```

```sh
docker network create proxy
docker run -d --name caddy --restart unless-stopped --network proxy -p 80:80 -p 443:443 \
  -v /srv/caddy/Caddyfile:/etc/caddy/Caddyfile:ro -v caddy_data:/data caddy:2-alpine
```

## 4. First release

```sh
lighting-deploy "$(git -C /srv/lighting/app rev-parse origin/master)"
cd /srv/lighting/app
scripts/deploy/access-link.sh on
docker compose --env-file /srv/lighting/.env -f docker-compose.production.yml run --rm first-admin
```

The second command closes both sites to everybody without the printed secret link, until you are ready. `access-link.sh off`
opens them, `show` prints the links again. The third one asks for the name and password of the first administrator.

Then sign in and import the lamps.

## 5. Releases from GitHub

Without this step a new version is released by the first command above, after `git -C /srv/lighting/app fetch`.

In the settings of your repository:

| Where | Name | Value |
|---|---|---|
| Environments → `production` → secret | `DEPLOY_SSH_KEY` | the content of `/root/lighting-deploy-key`; then delete the file |
| Actions → variables | `DEPLOY_HOST` | address of the server |
| | `DEPLOY_USER` | `lighting-deploy` |
| | `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan -t ed25519 <address>`; compare it with `/etc/ssh/ssh_host_ed25519_key.pub` on the server |
| Branches | rule for `master` | require a pull request and the checks `quality`, `frontend`, `backend`, `browser`, `release` |

From now on every merge into `master` is released.

## 6. Before you open the site

- Copy `/srv/lighting/backups` to another machine regularly, above all the files `lamps-….csv`. They are on the same disk as
  the database, so a broken disk would take both.
- Watch both addresses with any monitoring service. `https://<host>/api/health` answers 200 when the server works.
- For e-mail codes set the `SMTP_*` lines, for reports to the city `AUSEMIO_LIVE_CONFIRM`; run `release.sh` as below. Both are
  then switched on in the administration.
- Add the public address to Google Search Console and link to it from the pages of the city.

## What a release does

`scripts/deploy/release.sh /srv/lighting/.env` builds the images, copies the database, applies new migrations, starts the
application and waits until it answers. Run it by hand from `/srv/lighting/app` after a change of `.env`. The site is not
available for a few seconds.

`lighting-deploy <commit>` does the same with a chosen commit of `master`. If it does not start, the previous version is started
again, and the database returns to the copy when its structure has already changed.

`server-deploy.sh` is installed as `/usr/local/sbin/lighting-deploy` and does not update itself. After a change of that file run
`prepare-server.sh` again; it keeps `.env` and the data.

## Moving to another server

Prepare the new server by steps 1 to 4, with the old `.env`. Put the newest file from the old `/srv/lighting/backups` to the same
folder on the new server and run `scripts/deploy/restore.sh <file>`.
