#!/usr/bin/env bash
# backup.sh — Back up every database, every file volume and .env.
#
# Usage: bash backup.sh [target-dir]      (default: ./backups)
#   KEEP_DAYS=14 bash backup.sh           delete backups older than 14 days
#
# Copy the result off this server. A backup on the same disk is not a backup.
# Restore steps: docs/upgrading.md

set -euo pipefail
cd "$(dirname "$0")"

ROOT="${1:-backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
umask 077
mkdir -p "$ROOT"
OUT="$ROOT/.partial-$STAMP"
mkdir "$OUT"
trap 'rm -rf "$OUT"' EXIT   # never leave a half backup that looks complete

running() { [ -n "$(docker compose ps -q --status running "$1" 2>/dev/null)" ]; }
DID=0

if running postgres; then
  echo "==> Postgres"
  docker compose exec -T postgres sh -c 'pg_dumpall --clean --if-exists -U "$POSTGRES_USER"' | gzip > "$OUT/postgres.sql.gz"
  [[ "$(gunzip -c "$OUT/postgres.sql.gz" | tail -n 6)" == *"database cluster dump complete"* ]] || { echo "Error: the Postgres dump is incomplete" >&2; exit 1; }
  DID=1
fi
if running mariadb; then
  echo "==> MariaDB"
  docker compose exec -T mariadb sh -c \
    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mariadb-dump -u root --single-transaction --routines --databases mautic wordpress' \
    | gzip > "$OUT/mariadb.sql.gz"
  [[ "$(gunzip -c "$OUT/mariadb.sql.gz" | tail -n 3)" == *"Dump completed"* ]] || { echo "Error: the MariaDB dump is incomplete" >&2; exit 1; }
  DID=1
fi
[ "$DID" = 1 ] || { echo "Error: no database container is running. Nothing was backed up." >&2; exit 1; }

for V in n8n_data twenty_data chatwoot_data mautic_config mautic_media wp_data authelia_data; do
  docker volume inspect "aperture_$V" >/dev/null 2>&1 || continue
  echo "==> $V"
  docker run --rm -v "aperture_$V:/data:ro" alpine:3 tar cz -C /data . > "$OUT/$V.tar.gz"
done

# Without these secrets the database dump cannot be decrypted
cp .env "$OUT/env"

mv "$OUT" "$ROOT/$STAMP"
trap - EXIT
echo "✓  $ROOT/$STAMP ($(du -sh "$ROOT/$STAMP" | cut -f1))"

if [ -n "${KEEP_DAYS:-}" ]; then
  find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*-*' -mtime "+$KEEP_DAYS" -exec rm -rf {} +
fi
