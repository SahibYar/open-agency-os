#!/usr/bin/env bash
# client.sh — Run a separate CRM for each paying client on one server.
#
#   bash hosting/client.sh add acme crm.acme.com    create and start
#   bash hosting/client.sh list                     every client and its state
#   bash hosting/client.sh stop acme                pause (keeps all data)
#   bash hosting/client.sh start acme
#   bash hosting/client.sh backup acme              database + files + keys
#   bash hosting/client.sh restore acme <dir>       replace data from a backup
#   bash hosting/client.sh upgrade acme v2.77.0     backs up first
#   bash hosting/client.sh delete acme              backs up, then asks, then removes
#
# Needs the core profile running (Caddy). See docs/hosting.md.

set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "Error: $*" >&2; exit 1; }
CMD="${1:-}"; CLIENT="${2:-}"

usage() { sed -n '4,11p' "$0" | sed 's/^# *//'; exit "${1:-1}"; }
[ -n "$CMD" ] || usage

if [ "$CMD" != list ]; then
  [[ "$CLIENT" =~ ^[a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?$ ]] || die "client name: lowercase letters, numbers and hyphens, up to 30"
fi
DIR="hosting/clients/$CLIENT"
SITE="hosting/sites/$CLIENT.caddy"

dc() { docker compose -p "client-$CLIENT" --env-file "$DIR/.env" -f hosting/client-stack.yml "$@"; }
need() { [ -f "$DIR/.env" ] || die "no client called '$CLIENT'"; }
reload() {
  docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 || return 1
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1
}
site() {
  cat > "$SITE" <<EOF
$1 {
	reverse_proxy client-$CLIENT:3000
}
EOF
}

# Prints the backup folder. Every step is checked: a backup that failed must
# never look like one that worked, because upgrade and delete rely on it.
backup() {
  local out tmp
  out="backups/clients/$CLIENT/$(date +%Y%m%d-%H%M%S)"
  tmp="$out.partial"
  if (umask 077; mkdir -p "$tmp") \
    && dc exec -T db pg_dump -U crm --clean --if-exists crm > "$tmp/db.sql" \
    && grep -q 'PostgreSQL database dump complete' "$tmp/db.sql" \
    && gzip "$tmp/db.sql" \
    && docker run --rm -v "client-${CLIENT}_files:/data:ro" alpine:3 tar cz -C /data . > "$tmp/files.tar.gz" \
    && gzip -t "$tmp/files.tar.gz" \
    && cp "$DIR/.env" "$tmp/env" \
    && mv "$tmp" "$out"; then
    echo "$out"
  else
    rm -rf "$tmp"
    echo "Error: the backup of $CLIENT failed, nothing was saved" >&2
    return 1
  fi
}

case "$CMD" in
add)
  HOST="${3:-}"
  [[ "$HOST" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || die "usage: client.sh add <name> <crm.their-domain.com>"
  [ ! -e "$DIR" ] || die "'$CLIENT' already exists"
  if grep -qsxF "CLIENT_HOST=$HOST" hosting/clients/*/.env; then die "$HOST is already used by another client"; fi
  [ -n "$(docker compose ps -q --status running caddy 2>/dev/null)" ] || die "start Caddy first: docker compose --profile core up -d"
  VERSION=$(sed -n 's/^TWENTY_VERSION=//p' .env 2>/dev/null || true)
  (
    umask 077
    mkdir -p "$DIR"
    cat > "$DIR/.env" <<EOF
CLIENT=$CLIENT
CLIENT_HOST=$HOST
TWENTY_VERSION=${VERSION:-v2.76.0}
PG_PASSWORD=$(openssl rand -hex 24)
# Encrypts the client's mailbox tokens. Lose it and they must reconnect.
ENCRYPTION_KEY=$(openssl rand -hex 32)
GMAIL_ENABLED=false
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
CRM_MEMORY=1500m
WORKER_MEMORY=1500m
EOF
  )
  echo "==> Starting $CLIENT. The first start creates the database and can take several minutes."
  dc up -d --wait --wait-timeout 900 || die "it did not become healthy. See: docker compose -p client-$CLIENT logs crm
The files are in $DIR. Remove the attempt with: bash hosting/client.sh delete $CLIENT"
  site "$HOST"
  reload || { rm -f "$SITE"; die "Caddy rejected the new site, so it was not published"; }
  echo "✓  https://$HOST"
  echo "   1. Point an A record for $HOST at this server."
  echo "   2. Open it straight away and create the first account. Whoever signs up"
  echo "      first becomes the administrator; after that sign-up is by invitation only."
  ;;
list)
  for F in hosting/clients/*/.env; do
    [ -f "$F" ] || { echo "No clients yet."; break; }
    CLIENT=$(basename "$(dirname "$F")"); DIR="hosting/clients/$CLIENT"
    UP=$(dc ps -q --status running 2>/dev/null | wc -l | tr -d ' ')
    printf '%-20s %-34s %-10s %s/4 running\n' "$CLIENT" \
      "$(sed -n 's/^CLIENT_HOST=//p' "$F")" "$(sed -n 's/^TWENTY_VERSION=//p' "$F")" "$UP"
  done
  ;;
start) need; dc up -d --wait --wait-timeout 900; echo "✓  $CLIENT started" ;;
stop)  need; dc stop; echo "✓  $CLIENT stopped, data kept" ;;
backup) need; OUT=$(backup) || exit 1; echo "✓  $OUT"; echo "   Copy it to another server." ;;
restore)
  need; SRC="${3:-}"
  [ -f "$SRC/db.sql.gz" ] && [ -f "$SRC/files.tar.gz" ] && [ -f "$SRC/env" ] || die "usage: client.sh restore <name> <backup-dir>"
  gzip -t "$SRC/db.sql.gz" "$SRC/files.tar.gz" || die "that backup is damaged"
  [ "$(sed -n 's/^CLIENT=//p' "$SRC/env")" = "$CLIENT" ] || die "that backup belongs to another client"
  dc up -d --wait db
  SAVED=$(backup) || die "not restored"
  echo "==> Saved the current state first: $SAVED"
  dc stop crm worker
  # The dump only decrypts with the key and version it was made with
  for K in ENCRYPTION_KEY TWENTY_VERSION; do
    V=$(sed -n "s/^$K=//p" "$SRC/env"); sed -i.bak "s|^$K=.*|$K=$V|" "$DIR/.env"; rm -f "$DIR/.env.bak"
  done
  dc exec -T db psql -q -v ON_ERROR_STOP=1 -U crm -d postgres -c 'DROP DATABASE crm WITH (FORCE)' -c 'CREATE DATABASE crm OWNER crm'
  gunzip -c "$SRC/db.sql.gz" | dc exec -T db psql -q -v ON_ERROR_STOP=1 -U crm -d crm >/dev/null
  docker run --rm -i -v "client-${CLIENT}_files:/data" alpine:3 sh -c 'find /data -mindepth 1 -delete; tar xz -C /data' < "$SRC/files.tar.gz"
  dc exec -T redis redis-cli flushall >/dev/null
  dc up -d --wait --wait-timeout 900
  echo "✓  $CLIENT restored from $SRC"
  ;;
upgrade)
  need; NEW="${3:-}"
  [[ "$NEW" =~ ^v[0-9]+\.[0-9]+(\.[0-9]+)?$ ]] || die "usage: client.sh upgrade <name> v2.77.0"
  OUT=$(backup) || die "not upgraded"; echo "==> Backed up to $OUT"
  sed -i.bak "s|^TWENTY_VERSION=.*|TWENTY_VERSION=$NEW|" "$DIR/.env"; rm -f "$DIR/.env.bak"
  dc up -d --wait --wait-timeout 1200 || die "the upgrade failed. Go back with: bash hosting/client.sh restore $CLIENT $OUT"
  echo "✓  $CLIENT is on $NEW"
  ;;
delete)
  need
  printf "This removes %s's CRM and all its data. Type the name to confirm: " "$CLIENT"
  read -r ANSWER; [ "$ANSWER" = "$CLIENT" ] || die "not deleted"
  if [ -n "$(dc ps -q --status running db)" ]; then
    OUT=$(backup) || die "not deleted"
    echo "==> Last backup: $OUT"
  else
    printf "The database is not running, so no last backup can be made. Type DELETE to go on: "
    read -r ANSWER; [ "$ANSWER" = DELETE ] || die "not deleted"
  fi
  rm -f "$SITE"; reload || echo "Warning: could not reload Caddy" >&2
  dc down --volumes
  rm -rf "$DIR"
  echo "✓  $CLIENT deleted"
  ;;
*) usage ;;
esac
