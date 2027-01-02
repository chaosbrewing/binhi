#!/usr/bin/env bash
# Rehearses the whole independent deployment on this machine with made-up data, then removes it:
# build, start, migrate, smoke, security checks, seed, backup, restore, compare, and the "schema applied
# without a migration record" case. Needs Docker with Compose, Node 22, curl, openssl and age.
#   deploy/rehearse.sh            # build the image, run everything, clean up
#   KEEP=1 deploy/rehearse.sh     # leave the stack running afterwards
#   BINHI_BUILD_ARGS="..."        # extra arguments for docker build (for example a proxy and its CA)
# It uses its own project name, ports 8080 and 8443, throwaway secrets and volumes. It touches nothing else.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"
out="$here/deploy/out"
mkdir -p "$out"
# deploy/out belongs to this script: start it empty so nothing from an earlier run is mistaken for this one
find "$out" -maxdepth 1 -type f -delete
log="$out/rehearsal.log"
: > "$log"
export COMPOSE_PROJECT_NAME=binhi-rehearsal
export BINHI_IMAGE="binhi:rehearsal"
export BINHI_ENV_FILE="$out/binhi.env" BINHI_DB_ENV_FILE="$out/db.env"
export BINHI_SITE_ADDRESS=localhost BINHI_HTTP_PORT=8080 BINHI_HTTPS_PORT=8443
base="https://localhost:8443"
compose=(docker compose --project-directory "$here")
pass=0; fail=0
say() { echo "$*" | tee -a "$log"; }
ok() { pass=$((pass + 1)); say "PASS  $*"; }
bad() { fail=$((fail + 1)); say "FAIL  $*"; }
check() { local name="$1"; shift; if "$@" >> "$log" 2>&1; then ok "$name"; else bad "$name"; fi; }
cleanup() {
  if [ "${KEEP:-}" != "1" ]; then
    docker rm -f binhi-rehearsal-restored >/dev/null 2>&1 || true
    "${compose[@]}" --profile tools down --volumes --remove-orphans >> "$log" 2>&1 || true
    find "$out" -maxdepth 1 -type f \( -name '*.env' -o -name 'age.key' -o -name '*.dump' -o -name '*.dump.age' \) -exec shred -u {} + 2>/dev/null || true
  fi
}
trap cleanup EXIT
psql_db() { "${compose[@]}" exec -T db sh -c 'psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "'"$1"'" '"${2:-}"; }
migrate_on() { "${compose[@]}" run --rm -T -e "BINHI_DATABASE_URL=postgres://binhi:${pw}@db:5432/$1" migrate "${@:2}"; }

# start clean: remove anything an earlier rehearsal left behind (this project name only)
docker rm -f binhi-rehearsal-restored >/dev/null 2>&1 || true
"${compose[@]}" --profile tools down --volumes --remove-orphans >> "$log" 2>&1 || true

say "commit $(git rev-parse HEAD 2>/dev/null || echo unknown) · $(date -u +%FT%TZ)"

# ---- throwaway secrets, never printed ----
umask 077
pw="$(openssl rand -hex 24)"
printf 'POSTGRES_USER=binhi\nPOSTGRES_PASSWORD=%s\nPOSTGRES_DB=binhi\n' "$pw" > "$BINHI_DB_ENV_FILE"
printf 'BINHI_DATABASE_URL=postgres://binhi:%s@db:5432/binhi\nBINHI_SESSION_SECRET=%s\nBINHI_PUBLIC_URL=%s\nBINHI_ALLOW_SIGNUP=true\nBINHI_AI_ENABLED=false\nBINHI_BILLING_ENABLED=false\nBINHI_PLANS_ENFORCED=false\nBINHI_LEGAL_PUBLISHED=false\n' "$pw" "$(openssl rand -hex 32)" "$base" > "$BINHI_ENV_FILE"

# ---- A. build ----
# shellcheck disable=SC2086
check "A1 image builds from this checkout" docker build ${BINHI_BUILD_ARGS:-} --build-arg "SOURCE_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo unknown)" -t "$BINHI_IMAGE" .
say "      image id $(docker image inspect "$BINHI_IMAGE" --format '{{.Id}}')"
check "A4 image holds no env file, tests, docs or Replit files" sh -c '! docker run --rm --entrypoint sh "$0" -c "ls -a /app | grep -E \"^(\\.env.*|tests|docs|e2e|\\.replit|\\.git)$\"" ' "$BINHI_IMAGE"

# ---- C. database and migrations ----
check "db starts and is healthy" "${compose[@]}" up -d --wait db
check "C2 migration command refuses production without --confirm-production" sh -c '! "$@"' _ "${compose[@]}" run --rm -T migrate node dist/server/db/migrate.js
check "C1 migration command applies every migration to an empty database" "${compose[@]}" run --rm -T migrate
check "C1 running it a second time changes nothing and succeeds" "${compose[@]}" run --rm -T migrate
tables="$(psql_db binhi "-c \"select count(*) from information_schema.tables where table_schema='public' and table_name like 'binhi\\_%'\"")"
say "      binhi tables after migration: $tables"

# ---- B. runtime ----
check "app and proxy start and become healthy" "${compose[@]}" up -d --wait app proxy
check "B1 no Replit or host fallback variable is present in the app" sh -c '! "$@" | grep -E "^(REPLIT_|DATABASE_URL=|SESSION_SECRET=|PORT=)"' _ "${compose[@]}" exec -T app env
check "B2 app runs as a non-root user" sh -c '[ "$("$@")" != "0" ]' _ "${compose[@]}" exec -T app id -u
check "B2 app filesystem is read-only" sh -c '! "$@"' _ "${compose[@]}" exec -T app touch /app/probe
check "C2 app start did not migrate by itself (it says so in its log)" sh -c '"$@" 2>&1 | grep -q "Skipping startup migrations in production"' _ "${compose[@]}" logs app

# the proxy's own local certificate authority, so TLS is verified, not skipped
"${compose[@]}" exec -T proxy cat /data/caddy/pki/authorities/local/root.crt > "$out/proxy-root.crt" 2>> "$log" || true
cat "${SSL_CERT_FILE:-/etc/ssl/certs/ca-certificates.crt}" "$out/proxy-root.crt" > "$out/ca.pem" 2>> "$log" || cp "$out/proxy-root.crt" "$out/ca.pem"
export NODE_EXTRA_CA_CERTS="$out/ca.pem" SSL_CERT_FILE="$out/ca.pem" NO_PROXY="localhost,127.0.0.1" no_proxy="localhost,127.0.0.1"
curl_() { curl -sS --noproxy localhost --cacert "$out/ca.pem" "$@"; }

check "B3 smoke test passes through the proxy with all four flags off" node scripts/smoke.mjs "$base" --expect-dark
check "liveness answers" sh -c 'curl -sS --noproxy localhost --cacert "$0" "$1/api/live" | grep -q "\"ok\":true"' "$out/ca.pem" "$base"

# ---- E. network and security ----
check "E1 plain HTTP redirects to HTTPS" sh -c '[ "$(curl -sS --noproxy localhost -o /dev/null -w "%{http_code}" http://localhost:8080/api/live)" = "308" ]'
check "E1 HSTS header is sent" sh -c 'curl -sSI --noproxy localhost --cacert "$0" "$1/api/live" | grep -qi "^strict-transport-security:"' "$out/ca.pem" "$base"
check "E3 session cookie is Secure, HttpOnly and SameSite=Lax" sh -c 'curl -sS --noproxy localhost --cacert "$0" -D - -o /dev/null -X POST "$1/api/auth/signup" -H "x-binhi-request: editor" -H "content-type: application/json" -H "x-forwarded-for: ignored" -d "{\"email\":\"cookie-$(date +%s)@example.com\",\"password\":\"rehearsal only, made up\",\"displayName\":\"Cookie\"}" | grep -i "^set-cookie: binhi_session=" | grep -i "secure" | grep -i "httponly" | grep -qi "samesite=lax"' "$out/ca.pem" "$base"
forged() { local last=0; for n in $(seq 1 21); do last="$(curl_ -o /dev/null -w '%{http_code}' -X POST "$base/api/auth/login" -H 'x-binhi-request: editor' -H 'content-type: application/json' -H "x-forwarded-for: 198.51.100.$n" -d '{"email":"nobody@example.com","password":"whatever-whatever"}')"; done; [ "$last" = "429" ]; }
check "E2 a forged X-Forwarded-For does not escape the sign-in limit" forged
check "E4 the database is not published on any host port" sh -c '[ "$(docker inspect "$("$@")" --format "{{json .HostConfig.PortBindings}}")" = "{}" ]' _ "${compose[@]}" ps -q db

# ---- made-up data ----
# the sign-in limit above was used up for this address; a restart clears the in-memory limiter
"${compose[@]}" restart app >> "$log" 2>&1; "${compose[@]}" up -d --wait app >> "$log" 2>&1
if node deploy/seed-synthetic.mjs "$base" > "$out/seed.txt" 2>> "$log"; then ok "made-up account, site, image and publication created"; else bad "made-up data"; fi
site_path="$(tail -n 1 "$out/seed.txt" 2>/dev/null || true)"

# ---- B4 and freeze ----
start=$(date +%s)
check "B4 app stops cleanly on SIGTERM" "${compose[@]}" stop app
say "      stop took $(( $(date +%s) - start ))s; exit code $(docker inspect "$("${compose[@]}" ps -aq app)" --format '{{.State.ExitCode}}')"
check "B4 app exit code is 0" sh -c '[ "$(docker inspect "$("$@")" --format "{{.State.ExitCode}}")" = "0" ]' _ "${compose[@]}" ps -aq app

# ---- C3 backup, restore, compare ----
age-keygen -o "$out/age.key" >> "$log" 2>&1
recipient="$(age-keygen -y "$out/age.key")"
if dump="$(BINHI_BACKUP_AGE_RECIPIENT="$recipient" deploy/backup.sh "$out" 2>> "$log")"; then ok "C3 encrypted backup written with checksum ($(basename "$dump"), $(stat -c %s "$dump") bytes)"; else bad "C3 backup"; dump=""; fi
source_manifest="$(ls "$out"/binhi-*.manifest.txt | tail -n 1)"
check "C3 no plain dump is left beside the encrypted one" sh -c '! ls "$0"/binhi-*.dump 2>/dev/null | grep -q .' "$out"
if [ -n "$dump" ] && BINHI_BACKUP_AGE_IDENTITY="$out/age.key" deploy/restore.sh "$dump" binhi_restored > "$out/restored.manifest.txt" 2>> "$log"; then ok "C3 restore into a new empty database"; else bad "C3 restore"; fi
check "C3 restore refuses to overwrite an existing database" sh -c '! BINHI_BACKUP_AGE_IDENTITY="$0" deploy/restore.sh "$1" binhi_restored' "$out/age.key" "$dump"
check "C3 manifests match: same tables, row counts, content digests and schema" diff "$source_manifest" "$out/restored.manifest.txt"
check "C3 every stored image still matches its recorded size and SHA-256" grep -Eq '^assets_checked [1-9][0-9]* mismatched 0$' "$out/restored.manifest.txt"
say "      $(grep -c '^rows ' "$out/restored.manifest.txt") tables compared; $(grep '^assets_checked' "$out/restored.manifest.txt")"

# the app on the restored copy
docker rm -f binhi-rehearsal-restored >/dev/null 2>&1 || true
check "app starts on the restored copy" "${compose[@]}" run -d --name binhi-rehearsal-restored -e "BINHI_DATABASE_URL=postgres://binhi:${pw}@db:5432/binhi_restored" app
probe() { docker exec binhi-rehearsal-restored node -e "fetch('http://127.0.0.1:4100$1').then(r=>process.exit(r.status===$2?0:1),()=>process.exit(1))"; }
for _ in $(seq 1 30); do probe /api/health 200 2>/dev/null && break; sleep 1; done
check "restored copy is healthy" probe /api/health 200
check "restored copy serves the published site ($site_path)" probe "$site_path" 200

# ---- C4 a schema that was applied without a migration record (as Replit Publish does) ----
psql_db postgres '-c "create database binhi_diffed"' >> "$log" 2>&1
for f in migrations/0000_*.sql migrations/0001_*.sql; do psql_db binhi_diffed '-q -f -' < "$f" >> "$log" 2>&1; done
check "C4 the migration command fails safely on a schema with no migration record" sh -c '! "$@"' _ migrate_on binhi_diffed
when="$(node -e 'const j=require("./migrations/meta/_journal.json");console.log(j.entries[1].when)')"
hash="$(sha256sum migrations/0001_*.sql | cut -d' ' -f1)"
psql_db binhi_diffed "-c \"create schema if not exists drizzle; create table if not exists drizzle.binhi_migrations (id serial primary key, hash text not null, created_at bigint); insert into drizzle.binhi_migrations (hash, created_at) select '$hash', $when where not exists (select 1 from drizzle.binhi_migrations)\"" >> "$log" 2>&1
check "C4 after recording what is already applied, the remaining migrations apply" migrate_on binhi_diffed
"${compose[@]}" exec -T db sh -c 'psql -X -q -U "$POSTGRES_USER" -d binhi_diffed -f -' < deploy/manifest.sql 2>> "$log" | grep '^schema_' > "$out/diffed.schema.txt" || true
grep '^schema_' "$source_manifest" > "$out/source.schema.txt"
check "C4 the result has the same tables, columns, indexes and constraints as a normally migrated database" diff "$out/source.schema.txt" "$out/diffed.schema.txt"

# ---- software bill of materials ----
check "A3 bill of materials for the production dependencies" sh -c 'npm sbom --sbom-format=cyclonedx --omit=dev > "$0/sbom.cdx.json"' "$out"

say ""
say "$pass passed, $fail failed. Log: deploy/out/rehearsal.log"
[ "$fail" -eq 0 ]
