#!/usr/bin/env bash
# sso-user.sh — Create the first Authelia login.
#
# Usage: bash ops/sso-user.sh admin you@example.com
#   Prompts for the password. Nothing is stored except its hash.

set -euo pipefail
cd "$(dirname "$0")/.."

NAME="${1:-admin}"
EMAIL="${2:-}"
FILE=authelia/users_database.yml

[[ "$NAME" =~ ^[a-z0-9_-]+$ ]] || { echo "Error: username must be lowercase letters, numbers, - or _" >&2; exit 1; }
[[ "$EMAIL" =~ ^[^[:space:]\"@]+@[^[:space:]\"@]+$ ]] || { echo "Usage: bash ops/sso-user.sh <username> <email>" >&2; exit 1; }
if [ -f "$FILE" ]; then
  echo "Error: $FILE already exists. Add more users there by copying a block." >&2
  exit 1
fi

read -r -s -p "Password (12+ characters): " PASS; echo
read -r -s -p "Again: " PASS2; echo
[ "$PASS" = "$PASS2" ] || { echo "Error: passwords do not match" >&2; exit 1; }
[ "${#PASS}" -ge 12 ] || { echo "Error: use at least 12 characters" >&2; exit 1; }

HASH=$(docker run --rm "authelia/authelia:${AUTHELIA_VERSION:-4.39.28}" \
  authelia crypto hash generate argon2 --password "$PASS" | sed -n 's/^Digest: //p')
[ -n "$HASH" ] || { echo "Error: could not generate the hash" >&2; exit 1; }

umask 077
cat > "$FILE" <<EOF
---
users:
  ${NAME}:
    displayname: "${NAME}"
    password: "${HASH}"
    email: "${EMAIL}"
    groups:
      - admins
EOF
echo "✓  Created $FILE for ${NAME}"
