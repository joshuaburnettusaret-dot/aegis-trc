#!/usr/bin/env bash
# Prints fresh secrets for .env: Postgres password, JWT secret, and anon/service_role JWTs signed with it.
# Usage: ./gen-keys.sh >> .env
set -euo pipefail
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
sign() {
  local payload=$1 secret=$2
  local header; header=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
  local body; body=$(printf '%s' "$payload" | b64url)
  local sig; sig=$(printf '%s.%s' "$header" "$body" | openssl dgst -sha256 -hmac "$secret" -binary | b64url)
  printf '%s.%s.%s' "$header" "$body" "$sig"
}
JWT_SECRET=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 24)
IAT=$(date +%s)
EXP=$((IAT + 10*365*24*3600))
echo "POSTGRES_PASSWORD=$POSTGRES_PASSWORD"
echo "JWT_SECRET=$JWT_SECRET"
echo "ANON_KEY=$(sign "{\"role\":\"anon\",\"iss\":\"aegis-trc\",\"iat\":$IAT,\"exp\":$EXP}" "$JWT_SECRET")"
echo "SERVICE_ROLE_KEY=$(sign "{\"role\":\"service_role\",\"iss\":\"aegis-trc\",\"iat\":$IAT,\"exp\":$EXP}" "$JWT_SECRET")"
echo "CONNECTOR_KEY=$(openssl rand -hex 32)"   # encrypts read-only connector credentials at rest
