#!/usr/bin/env bash
# Nightly logical backup with retention.
set -euo pipefail
while true; do
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  # Write to a temp name first, so a failed dump never looks like a good backup.
  tmp="/backups/.aegis-trc-$ts.partial"
  if pg_dump -Fc -f "$tmp" && mv "$tmp" "/backups/aegis-trc-$ts.dump"; then
    echo "backup ok $ts"
  else
    echo "backup FAILED $ts" >&2
    find /backups -maxdepth 1 -name ".aegis-trc-$ts.partial" -delete
  fi
  find /backups -name 'aegis-trc-*.dump' -mtime +"${BACKUP_KEEP_DAYS}" -delete
  sleep 86400
done
