#!/usr/bin/env bash
# Rehearses BINHI behind the Cloudflare front door on this machine, on made-up data, with no Cloudflare
# account: Cloudflare's local runtime runs the Worker, which starts the real BINHI image and forwards to it.
#
#   cloudflare/rehearse.sh            # from the repository root; needs Docker and Node 22
#
# BINHI_IMAGE   an already built BINHI image to rehearse (default: build one as binhi:cf-rehearsal)
# BINHI_BUILD_ARGS  extra "docker build" arguments when it has to build
# KEEP=1        leave everything running afterwards
#
# It proves the routing file and the image work together. It does not prove anything about Cloudflare's
# own network: placement, cold starts there, secrets there, or the database provider.
set -uo pipefail
cd "$(dirname "$0")"
root="$(cd .. && pwd)"
out="$root/deploy/out/cloudflare"
log="$out/rehearsal.log"
port="${BINHI_CF_PORT:-8787}"
db=binhi-cf-rehearsal-db
base="http://127.0.0.1:$port"
pass=0; fail=0
rm -rf "$out"; mkdir -p "$out"
say() { echo "$*" | tee -a "$log"; }
ok() { pass=$((pass+1)); say "PASS  $*"; }
bad() { fail=$((fail+1)); say "FAIL  $*"; }
check() { local name="$1"; shift; if "$@" >> "$log" 2>&1; then ok "$name"; else bad "$name"; fi; }
curl_() { curl -sS -m 60 --noproxy localhost,127.0.0.1 "$@"; }
containers() { docker ps --format '{{.Names}}' | grep -E '^workerd-.*BinhiApp' | grep -v -- '-proxy$' || true; }
cleanup() {
  [ "${KEEP:-0}" = "1" ] && { say "KEEP=1: left running at $base"; return; }
  [ -n "${wrangler_pid:-}" ] && kill "$wrangler_pid" 2>/dev/null
  sleep 2
  docker ps --format '{{.Names}}' | grep -E '^workerd-.*BinhiApp' | xargs -r docker rm -f > /dev/null 2>&1
  docker rm -f "$db" > /dev/null 2>&1
  rm -rf .rehearsal wrangler.rehearsal.jsonc .dev.vars
}
trap cleanup EXIT

say "BINHI Cloudflare front door rehearsal, $(date -u +%Y-%m-%dT%H:%M:%SZ), commit $(git -C "$root" rev-parse --short HEAD 2>/dev/null || echo unknown)"
docker rm -f "$db" > /dev/null 2>&1

image="${BINHI_IMAGE:-}"
if [ -z "$image" ]; then
  image=binhi:cf-rehearsal
  # shellcheck disable=SC2086
  check "A1 the BINHI image builds" docker build ${BINHI_BUILD_ARGS:-} -t "$image" "$root"
fi
check "A2 front door dependencies install" npm ci --no-audit --no-fund
check "A3 the routing file type-checks" npm run typecheck

# Throwaway database and throwaway secrets. Nothing here outlives the run.
pw="$(openssl rand -hex 12)"; secret="$(openssl rand -hex 32)"
gateway="$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')"
docker run -d --name "$db" -e POSTGRES_USER=binhi -e POSTGRES_PASSWORD="$pw" -e POSTGRES_DB=binhi -p "$gateway:5544:5432" postgres:16-bookworm >> "$log" 2>&1
for _ in $(seq 1 30); do docker exec "$db" pg_isready -U binhi > /dev/null 2>&1 && break; sleep 1; done
dburl="postgres://binhi:$pw@$gateway:5544/binhi"
( umask 077; printf 'BINHI_DATABASE_URL=%s\nBINHI_SESSION_SECRET=%s\nBINHI_PUBLIC_URL=%s\nBINHI_IDLE_MINUTES=0\n' "$dburl" "$secret" "$base" > .dev.vars )
app_env=(-e NODE_ENV=production -e BINHI_DATABASE_URL="$dburl" -e BINHI_SESSION_SECRET="$secret" -e BINHI_PUBLIC_URL="$base")
check "B1 the schema is applied on purpose, by the migration command" docker run --rm "${app_env[@]}" "$image" node dist/server/db/migrate.js --confirm-production

# The local runtime builds whatever Dockerfile it is given; hand it the image that was just checked.
mkdir -p .rehearsal; printf 'FROM %s\n' "$image" > .rehearsal/Dockerfile
sed -e 's|"dockerfile": "../Dockerfile"|"dockerfile": "./.rehearsal/Dockerfile"|' -e 's|"build_context": ".."|"build_context": "./.rehearsal"|' wrangler.jsonc > wrangler.rehearsal.jsonc
WRANGLER_SEND_METRICS=false npx wrangler dev -c wrangler.rehearsal.jsonc --port "$port" --ip 127.0.0.1 > "$out/wrangler.log" 2>&1 &
wrangler_pid=$!
for _ in $(seq 1 90); do grep -q "Ready on" "$out/wrangler.log" 2>/dev/null && break; sleep 2; done
check "C1 Cloudflare's local runtime starts the Worker" grep -q "Ready on" "$out/wrangler.log"

t0=$(date +%s%N)
code="$(curl_ -o "$out/health.json" -w '%{http_code}' "$base/api/health")"
ms=$(( ($(date +%s%N) - t0) / 1000000 ))
if [ "$code" = "200" ]; then ok "C2 first request starts the container and is answered (${ms} ms on this machine)"; else bad "C2 first request answered ($code)"; fi
check "C3 exactly one BINHI container is running" test "$(containers | wc -l)" = "1"
name="$(containers | head -1)"
check "C4 the container was given no Replit variable" sh -c '! docker inspect -f "{{range .Config.Env}}{{println .}}{{end}}" "$0" | grep -q "^REPL"' "$name"
check "C5 the container trusts exactly one proxy" sh -c 'docker inspect -f "{{range .Config.Env}}{{println .}}{{end}}" "$0" | grep -qx "BINHI_TRUSTED_PROXY_HOPS=1"' "$name"
check "C6 the container runs as a non-root user" sh -c 'test "$(docker exec "$0" id -u)" != "0"' "$name"
check "D1 smoke test passes through the Worker with all four flags off" node "$root/scripts/smoke.mjs" "$base" --expect-dark
check "D2 the editor page is served" sh -c 'curl -sS -m 30 --noproxy localhost,127.0.0.1 "$0/" | grep -qi "<!doctype html"' "$base"
check "D3 session cookie is HttpOnly and SameSite=Lax" sh -c 'curl -sS -m 30 --noproxy localhost,127.0.0.1 -D - -o /dev/null -X POST "$0/api/auth/signup" -H "x-binhi-request: editor" -H "content-type: application/json" -d "{\"email\":\"cookie-$(date +%s)@example.com\",\"password\":\"rehearsal only, made up\",\"displayName\":\"Cookie\"}" | grep -i "^set-cookie: binhi_session=" | grep -i "httponly" | grep -qi "samesite=lax"' "$base"
if node "$root/deploy/seed-synthetic.mjs" "$base" > "$out/seed.txt" 2>> "$log"; then ok "D4 made-up account, site, image and publication created through the Worker"; else bad "D4 made-up data"; fi
site="$(tail -1 "$out/seed.txt")"
check "D5 the published site is served" sh -c 'test "$(curl -sS -m 30 --noproxy localhost,127.0.0.1 -o /dev/null -w "%{http_code}" "$0$1")" = "200"' "$base" "$site"
forged() { local last=0; for n in $(seq 1 21); do last="$(curl_ -o /dev/null -w '%{http_code}' -X POST "$base/api/auth/login" -H 'x-binhi-request: editor' -H 'content-type: application/json' -H "x-forwarded-for: 198.51.100.$n" -H "x-real-ip: 198.51.100.$n" -d '{"email":"nobody@example.com","password":"whatever-whatever"}')"; done; echo "last status $last"; [ "$last" = "429" ]; }
check "E1 a forged X-Forwarded-For does not escape the sign-in limit" forged

# The platform wipes the container's disk whenever it stops. Stop it and make sure nothing was lost.
docker rm -f "$name" >> "$log" 2>&1
sleep 3
t0=$(date +%s%N)
code="$(curl_ -o /dev/null -w '%{http_code}' "$base$site")"
[ "$code" = "200" ] || { sleep 5; code="$(curl_ -o /dev/null -w '%{http_code}' "$base$site")"; }
ms=$(( ($(date +%s%N) - t0) / 1000000 ))
if [ "$code" = "200" ]; then ok "F1 after the container is destroyed, a new one starts and the published site is still there (${ms} ms)"; else bad "F1 recovery after the container is destroyed ($code)"; fi
check "F2 still exactly one BINHI container" test "$(containers | wc -l)" = "1"
check "G1 no secret value appears in the rehearsal logs" sh -c '! grep -q -e "$0" -e "$1" "$2" "$3"' "$pw" "$secret" "$log" "$out/wrangler.log"

say "RESULT: $pass passed, $fail failed"
[ "$fail" = "0" ]
