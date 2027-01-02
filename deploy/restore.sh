#!/usr/bin/env bash
# Restore a dump made by deploy/backup.sh into a NEW, empty database on the "db" service, then print its manifest.
#   deploy/restore.sh <dump file> <new database name>
# It refuses to touch a database that already exists, so it can never overwrite live data.
# A dump ending in .age is decrypted with the key file named by BINHI_BACKUP_AGE_IDENTITY.
set -euo pipefail
dump="${1:?usage: deploy/restore.sh <dump file> <new database name>}"
target="${2:?usage: deploy/restore.sh <dump file> <new database name>}"
case "$target" in *[!a-z0-9_]*|"") echo "database name: lower-case letters, digits and underscores only" >&2; exit 2;; esac
here="$(cd "$(dirname "$0")/.." && pwd)"
compose=(docker compose --project-directory "$here")
sum="${dump%.dump*}.sha256"
if [ -f "$sum" ]; then (cd "$(dirname "$dump")" && sha256sum --check --quiet "$(basename "$sum")"); else echo "warning: no checksum file beside the dump" >&2; fi
exists="$("${compose[@]}" exec -T db sh -c 'psql -X -At -U "$POSTGRES_USER" -d postgres -c "select 1 from pg_database where datname = '"'$target'"'"')"
if [ "$exists" = "1" ]; then echo "refusing: database \"$target\" already exists" >&2; exit 3; fi
"${compose[@]}" exec -T db sh -c 'createdb -U "$POSTGRES_USER" "'"$target"'"'
if [ "${dump##*.}" = "age" ]; then
  age --decrypt --identity "${BINHI_BACKUP_AGE_IDENTITY:?set BINHI_BACKUP_AGE_IDENTITY to the age key file}" "$dump"
else
  cat "$dump"
fi | "${compose[@]}" exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" --no-owner --no-privileges --exit-on-error -d "'"$target"'"'
"${compose[@]}" exec -T db sh -c 'psql -X -q -U "$POSTGRES_USER" -d "'"$target"'" -f -' < "$here/deploy/manifest.sql"
