#!/usr/bin/env bash
# Loads the clearly-flagged demo tenant and makes the given existing user its owner.
# Usage: ./seed-demo.sh you@example.org
set -euo pipefail
cd "$(dirname "$0")"
docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 -v owner_email="${1:?owner email}" < db/seed-demo.sql
