# Running BINHI in containers

BINHI runs as one image behind a TLS reverse proxy with one PostgreSQL 16 database. Nothing here is tied to a
hosting provider. Replit keeps working from the same repository (`.replit` is unchanged).

| File | Purpose |
|---|---|
| `Dockerfile` | Multi-stage build. Runs as the unprivileged `node` user; needs no writable filesystem |
| `compose.yaml` | `proxy` (Caddy, TLS) → `app` → `db`. Only the proxy publishes ports. `migrate` runs only when asked |
| `deploy/Caddyfile` | TLS, HTTP-to-HTTPS redirect, HSTS, forwarding |
| `deploy/*.env.example` | The settings each service needs. Copy, fill in, never commit |
| `deploy/backup.sh`, `deploy/restore.sh` | Checksummed, optionally encrypted dump; restore into a new database only |
| `deploy/manifest.sql` | Counts and digests (no content) to prove a restored copy equals its source |
| `deploy/rehearse.sh` | Runs the whole procedure on made-up data on one machine and removes it afterwards |

## First start

```
cp deploy/db.env.example deploy/db.env && cp deploy/binhi.env.example deploy/binhi.env   # fill both in; chmod 600
export BINHI_SITE_ADDRESS=<public host name>
docker compose build
docker compose up -d --wait db
docker compose run --rm migrate
docker compose up -d --wait
node scripts/smoke.mjs https://<public host name> --expect-dark
```

## Rules the setup enforces

- **The schema changes only on purpose.** Starting the app in production never migrates. `docker compose run --rm migrate`
  runs `node dist/server/db/migrate.js --confirm-production`; without the flag it refuses. On a Replit deployment it
  always refuses, because Replit Publish manages that schema.
- **Secrets stay outside the image.** They come from `deploy/db.env` and `deploy/binhi.env` at run time. The database
  container sees only its own three settings.
- **One proxy is trusted.** `BINHI_TRUSTED_PROXY_HOPS=1` makes the app take the visitor's address from the proxy and
  ignore anything the visitor sent. Unset, the earlier behaviour applies (every forwarded address trusted).
- **One app instance.** Sign-in and API limits are kept in memory per process.
- **Health.** `/api/live`: the process answers. `/api/health`: it can also reach the database.

## Deploying a new version

1. Take a backup: `BINHI_BACKUP_AGE_RECIPIENT=<age public key> deploy/backup.sh <directory>`.
2. Build or pull the new image and set `BINHI_IMAGE` to it.
3. If the release has migrations: `npm run db:compat` reports whether the previous image still runs on the new
   schema. Then `docker compose run --rm migrate`.
4. `docker compose up -d --wait app`, then run the smoke test.

Rolling back: set `BINHI_IMAGE` to the previous image and `docker compose up -d --wait app`. Migrations are
forward-only, so if the previous image cannot run on the new schema, restore the backup from step 1 into a new
database (`deploy/restore.sh <dump> <new name>`) and point `BINHI_DATABASE_URL` at it.

## Rehearsal

`deploy/rehearse.sh` needs Docker with Compose, Node 22, curl, openssl and age. It uses its own project name, ports
8080 and 8443, throwaway secrets and made-up data, and removes everything when it ends. It also rehearses a database
whose schema was applied without a migration record: the migration command fails safely, and after recording what is
already applied the remaining migrations bring it to the same schema as a normally migrated database. That last step
is an illustration; a real database needs its own reviewed step based on what it actually contains.

## Cloudflare

BINHI can also run behind Cloudflare, with the same image and the database at a PostgreSQL provider. See `cloudflare/README.md`. The backup and restore scripts in this folder work on the Compose database container; a version that works on a database held by a provider is still to be written, and the provider's own backups do not replace it.
