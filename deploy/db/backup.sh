#!/usr/bin/env bash
# Nightly logical backup with retention.
set -euo pipefail
while true; do
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  pg_dump -Fc -f "/backups/aegis-trc-$ts.dump" && echo "backup ok $ts"
  find /backups -name 'aegis-trc-*.dump' -mtime +"${BACKUP_KEEP_DAYS}" -delete
  sleep 86400
done
