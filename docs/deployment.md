# Deployment

One server runs everything with Docker Compose (`docker-compose.production.yml`): the database, the backend, and one
Nginx that serves the public map and the admin panel by host name. The reverse proxy already running on the server
terminates HTTPS.

## What happens on a change

1. A pull request into `master` must pass four checks: `frontend`, `backend`, `browser`, `release`. Direct pushes to
   `master` are blocked by branch protection.
2. After the merge the same checks run on `master`, then the `deploy` job tells the server which commit to release.
3. The server fetches that commit, builds it, applies new migrations, restarts the application and waits until it is
   healthy. If it does not start, the previous commit is released again and the job fails. Migrations are not undone.

`scripts/deploy/smoke-test.sh` does the same with an empty throwaway database; it is the `release` check and also runs
locally.

## Another server or another city

Nothing in the code names a server. Change only:

| Where | Values |
|---|---|
| `/srv/lighting/.env` on the server | host names, proxy network, passwords, keys: see [`.env.production.example`](../.env.production.example) |
| GitHub repository variables | `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_KNOWN_HOSTS` |
| GitHub secret of the `production` environment | `DEPLOY_SSH_KEY` |

## Preparing a server (once)

Docker with Compose, Git and a reverse proxy in a Docker network are expected. As root, in the project directory:

1. `scripts/deploy/prepare-server.sh <deploy public key file>` creates the `lighting-deploy` user, whose key can run
   only the release command, clones the repository to `/srv/lighting/app` and writes `/srv/lighting/.env` with generated
   passwords.
2. Fill in the host names and `PROXY_NETWORK` in `/srv/lighting/.env`.
3. Route both hosts to `<COMPOSE_PROJECT_NAME>-web:8080` in the reverse proxy. It must set `X-Forwarded-For` to the
   visitor's address, because the limits on e-mail codes and logins count by it. For Caddy:

   ```
   mapa.example.sk, mapa-admin.example.sk {
   	encode zstd gzip
   	reverse_proxy lighting-web:8080
   }
   ```
4. After the first release create the administrator; it asks for a name and a password:

   ```
   cd /srv/lighting/app
   docker compose --env-file /srv/lighting/.env -f docker-compose.production.yml run --rm first-admin
   ```

The lamps are then imported in the admin panel.

## By hand

- Release or go back to a commit of `master`: `/usr/local/sbin/lighting-deploy <full commit id>`
- Logs: `docker compose --env-file /srv/lighting/.env -f docker-compose.production.yml logs -f backend`
- Copy of the database: `docker exec lighting-db-1 pg_dump -U postgres -Fc lighting > lighting.dump`. No automatic
  backup is set up.
