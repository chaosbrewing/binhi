#!/usr/bin/env bash
# Dump the BINHI database from the running "db" service, with a checksum, optionally encrypted.
#   deploy/backup.sh <output directory>
# BINHI_BACKUP_AGE_RECIPIENT=<age public key>  encrypt with age and remove the plain dump (required off a test machine).
# pg_dump runs inside the database container, so its version always matches the server.
# The dump is personal data: keep it encrypted, in a place only the owner can read.
set -euo pipefail
out="${1:?usage: deploy/backup.sh <output directory>}"
here="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$out"
umask 077
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump="$out/binhi-$stamp.dump"
compose=(docker compose --project-directory "$here")
"${compose[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' > "$dump"
"${compose[@]}" exec -T db sh -c 'psql -X -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < "$here/deploy/manifest.sql" > "$out/binhi-$stamp.manifest.txt"
if [ -n "${BINHI_BACKUP_AGE_RECIPIENT:-}" ]; then
  age --recipient "$BINHI_BACKUP_AGE_RECIPIENT" --output "$dump.age" "$dump"
  rm -f -- "$dump"
  dump="$dump.age"
fi
(cd "$out" && sha256sum "$(basename "$dump")" > "binhi-$stamp.sha256")
echo "$dump"
